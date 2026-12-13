#!/usr/bin/env bash
set -euo pipefail

# Setup isolated preview worktree, preview Daphne service (port 8001),
# Nginx signed-cookie routing, sudoers restart rules, and native Linux agy + proxy.
# Run on the WSL Ubuntu server with sudo:
#   sudo bash deploy/setup_develop.sh

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PREVIEW_DIR="${DEVELOP_PREVIEW_DIR:-${APP_DIR}-preview}"
PREVIEW_BRANCH="${DEVELOP_PREVIEW_BRANCH:-develop-preview}"
MAIN_BRANCH="${DEVELOP_MAIN_BRANCH:-main}"

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: Please run with sudo: sudo bash deploy/setup_develop.sh" >&2
  exit 1
fi

SERVICE_USER="${DEVELOP_SERVICE_USER:-}"
if [ -z "$SERVICE_USER" ]; then
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    SERVICE_USER="$SUDO_USER"
  else
    AGY_CLI_DIR="$(find /home -maxdepth 3 -type d -name 'antigravity-cli' 2>/dev/null | head -n1 || true)"
    if [ -n "$AGY_CLI_DIR" ]; then
      SERVICE_USER="$(stat -c '%U' "$AGY_CLI_DIR")"
    else
      SERVICE_USER="$(stat -c '%U' "$APP_DIR")"
    fi
  fi
fi

echo "==> [1/7] Detecting native Antigravity CLI (agy), login home, and proxy..."
AGY_BIN="${DEVELOP_AGY_BIN:-}"
if [ -z "$AGY_BIN" ]; then
  if [ -x /usr/local/bin/agy ]; then
    AGY_BIN="/usr/local/bin/agy"
  elif command -v agy >/dev/null 2>&1; then
    AGY_BIN="$(command -v agy)"
  else
    AGY_BIN="$(find /mnt/c/Users -maxdepth 5 \( -path '*/.gemini/bin/agy.exe' -o -path '*/AppData/Local/agy/bin/agy.exe' \) 2>/dev/null | head -n1 || true)"
  fi
fi

AGY_HOME="${DEVELOP_AGY_HOME:-}"
if [ -z "$AGY_HOME" ]; then
  SERVICE_HOME="$(getent passwd "$SERVICE_USER" | cut -d: -f6 || true)"
  if [ -n "$SERVICE_HOME" ] && [ -d "$SERVICE_HOME/.gemini" ]; then
    AGY_HOME="$SERVICE_HOME"
  elif [ -d "/root/.gemini" ]; then
    AGY_HOME="/root"
  fi
fi

AGY_PROXY="${DEVELOP_AGY_PROXY:-${HTTPS_PROXY:-${HTTP_PROXY:-}}}"
if [ -z "$AGY_PROXY" ] && ss -tln 2>/dev/null | grep -q ':12082 '; then
  AGY_PROXY="http://127.0.0.1:12082"
fi

echo "APP_DIR=$APP_DIR | PREVIEW_DIR=$PREVIEW_DIR | SERVICE_USER=$SERVICE_USER"
echo "AGY_BIN=${AGY_BIN:-not-found} | AGY_HOME=${AGY_HOME:-default} | AGY_PROXY=${AGY_PROXY:-none}"

echo "==> [2/7] Preparing isolated git worktree at $PREVIEW_DIR..."
git config --global --add safe.directory "$APP_DIR" || true
git config --global --add safe.directory "$PREVIEW_DIR" || true
git -C "$APP_DIR" config core.fileMode false || true

if [ ! -e "$PREVIEW_DIR/.git" ]; then
  git -C "$APP_DIR" worktree prune || true
  if git -C "$APP_DIR" show-ref --verify --quiet "refs/heads/$PREVIEW_BRANCH"; then
    git -C "$APP_DIR" worktree add "$PREVIEW_DIR" "$PREVIEW_BRANCH"
  else
    git -C "$APP_DIR" worktree add -b "$PREVIEW_BRANCH" "$PREVIEW_DIR" "$MAIN_BRANCH"
  fi
fi
git -C "$PREVIEW_DIR" config core.fileMode false || true

echo "==> [3/7] Preparing preview virtualenv, SQLite DB, and frontend build..."
mkdir -p "$PREVIEW_DIR/backend/data" "$PREVIEW_DIR/backend/media" "$PREVIEW_DIR/backend/staticfiles"
if [ ! -e "$PREVIEW_DIR/backend/.venv" ] && [ -d "$APP_DIR/backend/.venv" ]; then
  ln -s "$APP_DIR/backend/.venv" "$PREVIEW_DIR/backend/.venv"
fi
if [ ! -f "$PREVIEW_DIR/backend/data/db.sqlite3" ] && [ -f "$APP_DIR/backend/data/db.sqlite3" ]; then
  cp "$APP_DIR/backend/data/db.sqlite3" "$PREVIEW_DIR/backend/data/db.sqlite3"
fi
if [ ! -e "$PREVIEW_DIR/frontend/node_modules" ] && [ -d "$APP_DIR/frontend/node_modules" ]; then
  ln -s "$APP_DIR/frontend/node_modules" "$PREVIEW_DIR/frontend/node_modules"
fi

if [ -f "$APP_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$APP_DIR/.env"
  set +a
fi

(
  cd "$APP_DIR/backend"
  "$APP_DIR/backend/.venv/bin/python" manage.py migrate --noinput
)

(
  cd "$PREVIEW_DIR/backend"
  DB_ENGINE=sqlite \
  SQLITE_PATH="$PREVIEW_DIR/backend/data/db.sqlite3" \
  STATIC_URL=/preview/static/ \
  MEDIA_URL=/preview/media/ \
  "$APP_DIR/backend/.venv/bin/python" manage.py migrate --noinput
  STATIC_URL=/preview/static/ \
  "$APP_DIR/backend/.venv/bin/python" manage.py collectstatic --noinput
)

(
  cd "$PREVIEW_DIR/frontend"
  VITE_BASE_PATH=/preview/ \
  VITE_API_BASE_URL=/preview/api \
  VITE_WS_BASE_PREFIX=/preview \
  npm run build
)

echo "==> [4/7] Updating $APP_DIR/.env with DEVELOP_* settings..."
touch "$APP_DIR/.env"
ensure_env() {
  local key="$1"
  local val="$2"
  if grep -q "^${key}=" "$APP_DIR/.env"; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$APP_DIR/.env"
  else
    printf '%s=%s\n' "$key" "$val" >> "$APP_DIR/.env"
  fi
}

ensure_env "DEVELOP_ENABLED" "True"
ensure_env "DEVELOP_REPO_DIR" "$APP_DIR"
ensure_env "DEVELOP_PREVIEW_DIR" "$PREVIEW_DIR"
ensure_env "DEVELOP_PREVIEW_BRANCH" "$PREVIEW_BRANCH"
ensure_env "DEVELOP_MAIN_BRANCH" "$MAIN_BRANCH"
ensure_env "DEVELOP_PREVIEW_PORT" "8001"
ensure_env "DEVELOP_PREVIEW_PUBLIC_PATH" "/preview/"
if [ -n "$AGY_BIN" ]; then
  ensure_env "DEVELOP_AGY_BIN" "$AGY_BIN"
fi
if [ -n "$AGY_HOME" ]; then
  ensure_env "DEVELOP_AGY_HOME" "$AGY_HOME"
fi
if [ -n "$AGY_PROXY" ]; then
  ensure_env "DEVELOP_AGY_PROXY" "$AGY_PROXY"
fi

echo "==> [5/7] Setting permissions & sudoers for service user ($SERVICE_USER)..."
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR" "$PREVIEW_DIR"
chmod a+rx "$(dirname "$APP_DIR")" "$APP_DIR" "$APP_DIR/frontend" "$APP_DIR/frontend/dist" "$APP_DIR/backend" "$APP_DIR/backend/staticfiles" "$APP_DIR/backend/media" || true
chmod a+rx "$(dirname "$PREVIEW_DIR")" "$PREVIEW_DIR" "$PREVIEW_DIR/frontend" "$PREVIEW_DIR/frontend/dist" "$PREVIEW_DIR/backend" "$PREVIEW_DIR/backend/staticfiles" "$PREVIEW_DIR/backend/media" || true

cat > /etc/sudoers.d/pishkar-develop <<EOF
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl restart pishkar-backend, /bin/systemctl restart pishkar-preview, /bin/systemctl reload nginx, /usr/bin/systemctl restart pishkar-backend, /usr/bin/systemctl restart pishkar-preview, /usr/bin/systemctl reload nginx
EOF
chmod 440 /etc/sudoers.d/pishkar-develop

echo "==> [6/7] Installing pishkar-preview systemd service & aligning pishkar-backend..."
sed \
  -e "s|User=www-data|User=$SERVICE_USER|g" \
  -e "s|Group=www-data|Group=$SERVICE_USER|g" \
  -e "s|/opt/pishkar-preview|$PREVIEW_DIR|g" \
  -e "s|/opt/pishkar|$APP_DIR|g" \
  "$APP_DIR/deploy/pishkar-preview.service" > /etc/systemd/system/pishkar-preview.service

if [ -f /etc/systemd/system/pishkar-backend.service ]; then
  sed -i "s|^User=.*|User=$SERVICE_USER|; s|^Group=.*|Group=$SERVICE_USER|" /etc/systemd/system/pishkar-backend.service
fi

systemctl daemon-reload
systemctl enable --now pishkar-preview
systemctl restart pishkar-backend || true

echo "==> [7/7] Updating Nginx signed-cookie preview routing..."
NGINX_SITE="/etc/nginx/sites-available/pishkar"
LISTEN_PORT="8888"
SERVER_NAME="_"
if [ -f "$NGINX_SITE" ]; then
  cp "$NGINX_SITE" "/root/pishkar.nginx.bak.$(date +%Y%m%d%H%M%S)"
  DETECTED_PORT="$(grep -E '^\s*listen\s+[0-9]+' "$NGINX_SITE" | head -n1 | sed -E 's/^\s*listen\s+([0-9]+).*/\1/' || true)"
  DETECTED_NAME="$(grep -E '^\s*server_name\s+' "$NGINX_SITE" | head -n1 | sed -E 's/^\s*server_name\s+([^;]+);.*/\1/' || true)"
  [ -n "$DETECTED_PORT" ] && LISTEN_PORT="$DETECTED_PORT"
  [ -n "$DETECTED_NAME" ] && SERVER_NAME="$DETECTED_NAME"
fi

sed \
  -e "s|listen 80;|listen ${LISTEN_PORT};|g" \
  -e "s|server_name _;|server_name ${SERVER_NAME};|g" \
  -e "s|/opt/pishkar-preview|$PREVIEW_DIR|g" \
  -e "s|/opt/pishkar|$APP_DIR|g" \
  "$APP_DIR/deploy/nginx-pishkar.conf" > "$NGINX_SITE"

ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/pishkar
nginx -t
systemctl reload nginx

echo ""
echo "Done! /develop studio and signed-cookie live preview are active on port ${LISTEN_PORT}."
