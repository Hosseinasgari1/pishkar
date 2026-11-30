#!/usr/bin/env bash
set -euo pipefail

# One-shot bare-metal setup script for Pishkar on Ubuntu/Debian (without Docker).
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/Hosseinasgari1/pishkar/main/deploy/setup_server.sh | sudo bash
# Optional arguments: [domain_or_ip] [port]
#   curl -fsSL https://raw.githubusercontent.com/Hosseinasgari1/pishkar/main/deploy/setup_server.sh | sudo bash -s -- example.com 80

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: Please run this script as root or with sudo." >&2
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "ERROR: This automatic setup script currently supports Ubuntu/Debian (apt-get)." >&2
  exit 1
fi

SERVER_HOST_ARG="${1:-${SERVER_HOST:-}}"
APP_PORT="${2:-${APP_PORT:-80}}"
ENABLE_SSL="${ENABLE_SSL:-false}"
REPO_URL="${REPO_URL:-https://github.com/Hosseinasgari1/pishkar.git}"
BRANCH="${BRANCH:-main}"

echo "==> [1/8] Installing system dependencies (Python, Git, Nginx, build tools)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  git curl ca-certificates gnupg \
  python3 python3-venv python3-dev build-essential libpq-dev \
  nginx openssl

echo "==> [2/8] Checking Node.js (>= 20 required for Vite build)..."
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
fi
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "Installing Node.js 22.x LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y --no-install-recommends nodejs
fi
echo "Using Node $(node -v) and Python $(python3 --version)"

echo "==> [3/8] Preparing repository directory..."
SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
APP_DIR="${APP_DIR:-}"

if [ -z "$APP_DIR" ] && [ -n "$SCRIPT_SOURCE" ] && [ -f "$SCRIPT_SOURCE" ]; then
  CANDIDATE_DIR="$(cd "$(dirname "$SCRIPT_SOURCE")/.." && pwd)"
  if [ -f "$CANDIDATE_DIR/backend/manage.py" ] && [ -f "$CANDIDATE_DIR/frontend/package.json" ]; then
    case "$CANDIDATE_DIR" in
      /root/*)
        echo "Note: Current repo is inside /root; deploying cleanly to /opt/pishkar so Nginx can read static files."
        ;;
      *)
        APP_DIR="$CANDIDATE_DIR"
        ;;
    esac
  fi
fi

if [ -z "$APP_DIR" ] && [ -f "$PWD/backend/manage.py" ] && [ -f "$PWD/frontend/package.json" ]; then
  case "$PWD" in
    /root/*)
      echo "Note: Working directory is inside /root; deploying cleanly to /opt/pishkar."
      ;;
    *)
      APP_DIR="$PWD"
      ;;
  esac
fi

APP_DIR="${APP_DIR:-/opt/pishkar}"
mkdir -p "$(dirname "$APP_DIR")"

if [ -d "$APP_DIR/.git" ]; then
  echo "Repository already exists in $APP_DIR; pulling latest changes..."
  git config --global --add safe.directory "$APP_DIR" || true
  if [ -z "$(git -C "$APP_DIR" status --porcelain)" ]; then
    git -C "$APP_DIR" pull --ff-only origin "$BRANCH" || true
  else
    echo "Local edits detected in $APP_DIR; skipping git pull."
  fi
else
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  git config --global --add safe.directory "$APP_DIR" || true
fi

echo "==> [4/8] Configuring production .env..."
case "$APP_DIR" in
  /home/*)
    chmod o+rx "$(dirname "$APP_DIR")" || true
    ;;
esac

PUBLIC_IP="$(curl -4 -fsS --max-time 4 https://api.ipify.org 2>/dev/null || true)"
LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
PRIMARY_HOST="${SERVER_HOST_ARG:-${PUBLIC_IP:-${LOCAL_IP:-127.0.0.1}}}"

if [ -f "$APP_DIR/.env" ]; then
  if grep -Eqv '^\s*(#|$|[A-Za-z_][A-Za-z0-9_]*=)' "$APP_DIR/.env"; then
    echo "Warning: Existing $APP_DIR/.env contains invalid syntax; backing up to .env.bak and regenerating."
    mv "$APP_DIR/.env" "$APP_DIR/.env.bak"
  fi
fi

if [ ! -f "$APP_DIR/.env" ] || [ "${FORCE_ENV:-0}" = "1" ]; then
  SECRET_KEY_VAL="$(python3 -c 'import secrets; print(secrets.token_urlsafe(50))')"
  ALLOWED_LIST="$(python3 - "$PRIMARY_HOST" "$PUBLIC_IP" "$LOCAL_IP" <<'PY'
import sys
hosts = []
for item in sys.argv[1:] + ["localhost", "127.0.0.1"]:
    item = item.strip()
    if item and item not in hosts:
        hosts.append(item)
print(",".join(hosts))
PY
)"
  ORIGINS_LIST="$(python3 - "$APP_PORT" "$PRIMARY_HOST" "$PUBLIC_IP" "$LOCAL_IP" <<'PY'
import re, sys
port = sys.argv[1].strip() or "80"
origins = []
for host in sys.argv[2:]:
    host = host.strip()
    if not host:
        continue
    suffix = "" if port == "80" else f":{port}"
    http_origin = f"http://{host}{suffix}"
    if http_origin not in origins:
        origins.append(http_origin)
    if not re.fullmatch(r"\d+\.\d+\.\d+\.\d+", host):
        https_origin = f"https://{host}"
        if https_origin not in origins:
            origins.append(https_origin)
print(",".join(origins))
PY
)"
  CSRF_LIST="$ORIGINS_LIST"
  if [ "${ALLOW_TRYCLOUDFLARE:-0}" = "1" ]; then
    ALLOWED_LIST="${ALLOWED_LIST},.trycloudflare.com"
    CSRF_LIST="${CSRF_LIST},https://*.trycloudflare.com"
  fi
  COOKIE_SECURE="False"
  if [ "$ENABLE_SSL" = "true" ] || [ "$ENABLE_SSL" = "1" ]; then
    COOKIE_SECURE="True"
  fi

  cat > "$APP_DIR/.env" <<EOF
DJANGO_SETTINGS_MODULE=config.settings.prod
DEBUG=False
SECRET_KEY=$SECRET_KEY_VAL
ALLOWED_HOSTS=$ALLOWED_LIST
CORS_ALLOWED_ORIGINS=$ORIGINS_LIST
CSRF_TRUSTED_ORIGINS=$CSRF_LIST
JWT_REFRESH_COOKIE_SECURE=$COOKIE_SECURE
SECURE_SSL_REDIRECT=False
USE_X_FORWARDED_HOST=True
SECURE_HSTS_SECONDS=0
DB_ENGINE=sqlite
SQLITE_PATH=$APP_DIR/backend/data/db.sqlite3
SMS_BACKEND=console
EXPOSE_TEST_OTP=${EXPOSE_TEST_OTP:-True}
OTP_TTL_SECONDS=120
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_ATTEMPTS=5
OTP_HOURLY_RATE=10/hour
PLATFORM_FEE_PERCENT=0
PAYMENT_GATEWAY_BACKEND=fake
FAKE_GATEWAY_ENABLED=True
MIN_WITHDRAW_AMOUNT=50000
DEPOSIT_CONFIRM_TIMEOUT_HOURS=24
FINAL_RELEASE_AUTO_HOURS=72
JOB_INVITE_TTL_SECONDS=600
JOB_INVITE_BATCH_SIZE=3
JOB_MEDIA_STORAGE_BACKEND=local
JWT_ACCESS_MINUTES=15
JWT_REFRESH_DAYS=7
JWT_REFRESH_COOKIE_NAME=refresh_token
JWT_REFRESH_COOKIE_SAMESITE=Lax
VITE_API_BASE_URL=/api
EOF
  chown root:www-data "$APP_DIR/.env"
  chmod 640 "$APP_DIR/.env"
  echo "Generated $APP_DIR/.env for host: $PRIMARY_HOST"
else
  echo "Using existing $APP_DIR/.env"
fi

echo "==> [5/8] Building backend & frontend via deploy/deploy.sh..."
chmod +x "$APP_DIR/deploy/deploy.sh"
bash "$APP_DIR/deploy/deploy.sh"

echo "==> [6/8] Installing systemd services (Gunicorn & invite expiry timer)..."
cat > /etc/systemd/system/pishkar-backend.service <<EOF
[Unit]
Description=Pishkar Django Gunicorn Service
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=$APP_DIR/backend
EnvironmentFile=$APP_DIR/.env
ExecStart=$APP_DIR/backend/.venv/bin/daphne -b 127.0.0.1 -p 8000 config.asgi:application
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/pishkar-expire.service <<EOF
[Unit]
Description=Expire stale Pishkar job invites

[Service]
Type=oneshot
User=www-data
Group=www-data
WorkingDirectory=$APP_DIR/backend
EnvironmentFile=$APP_DIR/.env
ExecStart=$APP_DIR/backend/.venv/bin/python manage.py expire_invites
EOF

cat > /etc/systemd/system/pishkar-expire.timer <<EOF
[Unit]
Description=Run Pishkar expire_invites every minute

[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
Unit=pishkar-expire.service

[Install]
WantedBy=timers.target
EOF

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable pishkar-backend pishkar-expire.timer
  systemctl restart pishkar-backend
  systemctl start pishkar-expire.timer
else
  echo "Note: systemd is not active on this host; starting Gunicorn directly as www-data."
  if [ -f /run/pishkar-gunicorn.pid ]; then
    kill "$(cat /run/pishkar-gunicorn.pid)" 2>/dev/null || true
  fi
  su -s /bin/sh www-data -c "cd '$APP_DIR/backend' && nohup '$APP_DIR/backend/.venv/bin/daphne' -b 127.0.0.1 -p 8000 config.asgi:application >/tmp/pishkar-daphne.log 2>&1 & echo \$! > '$APP_DIR/backend/data/daphne.pid'"
fi

echo "==> [7/8] Configuring Nginx reverse proxy & static/media serving on port $APP_PORT..."
NGINX_SITE_CONTENT="$(cat <<EOF
server {
    listen $APP_PORT;
    server_name _;

    client_max_body_size 60M;

    root $APP_DIR/frontend/dist;
    index index.html;

    location = /sw.js {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
        try_files \$uri =404;
    }

    location = /manifest.webmanifest {
        add_header Cache-Control "no-cache";
        try_files \$uri =404;
    }

    location /assets/ {
        expires 30d;
        add_header Cache-Control "public, immutable";
        try_files \$uri =404;
    }

    location /static/ {
        alias $APP_DIR/backend/staticfiles/;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }

    location /media/ {
        alias $APP_DIR/backend/media/;
        expires 7d;
        add_header Cache-Control "public";
    }

    location /api/ {
        set \$forwarded_proto \$scheme;
        if (\$http_x_forwarded_proto != "") {
            set \$forwarded_proto \$http_x_forwarded_proto;
        }
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$forwarded_proto;
        proxy_read_timeout 120s;
    }

    location /ws/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_read_timeout 86400s;
    }

    location /admin/ {
        set \$forwarded_proto \$scheme;
        if (\$http_x_forwarded_proto != "") {
            set \$forwarded_proto \$http_x_forwarded_proto;
        }
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$forwarded_proto;
        proxy_read_timeout 120s;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
)"

if [ -d /etc/nginx/sites-available ]; then
  printf '%s\n' "$NGINX_SITE_CONTENT" > /etc/nginx/sites-available/pishkar
  ln -sf /etc/nginx/sites-available/pishkar /etc/nginx/sites-enabled/pishkar
  if [ "$APP_PORT" = "80" ] && [ -e /etc/nginx/sites-enabled/default ]; then
    rm -f /etc/nginx/sites-enabled/default
  fi
else
  printf '%s\n' "$NGINX_SITE_CONTENT" > /etc/nginx/conf.d/pishkar.conf
fi

nginx -t
if [ -d /run/systemd/system ]; then
  systemctl enable --now nginx
  systemctl reload nginx
else
  nginx -s reload 2>/dev/null || nginx
fi

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "${APP_PORT}/tcp" >/dev/null 2>&1 || true
fi

echo "==> [8/8] Verifying live service..."
HEALTH_OK=0
for _i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health/" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

ACCESS_PORT_SUFFIX=""
if [ "$APP_PORT" != "80" ]; then
  ACCESS_PORT_SUFFIX=":${APP_PORT}"
fi

echo ""
echo "=========================================================="
if [ "$HEALTH_OK" = "1" ]; then
  echo "Pishkar is LIVE!"
else
  echo "Setup finished, please check logs: journalctl -u pishkar-backend -n 50"
fi
echo "App URL     : http://${PRIMARY_HOST}${ACCESS_PORT_SUFFIX}"
echo "Health API  : http://127.0.0.1:${APP_PORT}/api/health/"
echo "Install Dir : $APP_DIR"
echo "Env File    : $APP_DIR/.env"
echo ""
echo "Optional commands:"
echo "  Create admin user : cd $APP_DIR/backend && sudo -u www-data .venv/bin/python manage.py createsuperuser"
echo "  Seed demo workers : cd $APP_DIR/backend && sudo -u www-data .venv/bin/python manage.py seed_demo_workers"
echo "  Update later      : cd $APP_DIR && sudo git pull origin $BRANCH && sudo bash deploy/deploy.sh"
echo "=========================================================="
