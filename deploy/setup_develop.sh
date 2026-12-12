#!/usr/bin/env bash
set -euo pipefail

# Setup isolated /preview/ worktree, preview Daphne service (port 8001),
# Nginx routing (/preview/*), sudoers restart rules, and Antigravity CLI path.
# Run on the WSL Ubuntu server with sudo:
#   sudo bash deploy/setup_develop.sh

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PREVIEW_DIR="${DEVELOP_PREVIEW_DIR:-/opt/pishkar-preview}"
PREVIEW_BRANCH="${DEVELOP_PREVIEW_BRANCH:-develop-preview}"
MAIN_BRANCH="${DEVELOP_MAIN_BRANCH:-main}"
SERVICE_USER="${DEVELOP_SERVICE_USER:-${SUDO_USER:-www-data}}"

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: Please run with sudo: sudo bash deploy/setup_develop.sh" >&2
  exit 1
fi

echo "==> [1/7] Detecting Antigravity CLI (agy)..."
AGY_BIN="${DEVELOP_AGY_BIN:-}"
if [ -z "$AGY_BIN" ]; then
  if command -v agy >/dev/null 2>&1; then
    AGY_BIN="$(command -v agy)"
  else
    AGY_BIN="$(find /mnt/c/Users -maxdepth 5 -path '*/AppData/Local/agy/bin/agy.exe' 2>/dev/null | head -n1 || true)"
  fi
fi

if [ -n "$AGY_BIN" ]; then
  echo "Found Antigravity CLI: $AGY_BIN"
else
  echo "WARNING: agy CLI not auto-detected. Set DEVELOP_AGY_BIN in $APP_DIR/.env after setup."
fi

echo "==> [2/7] Preparing isolated git worktree at $PREVIEW_DIR..."
git config --global --add safe.directory "$APP_DIR" || true
git config --global --add safe.directory "$PREVIEW_DIR" || true

if [ ! -e "$PREVIEW_DIR/.git" ]; then
  git -C "$APP_DIR" worktree prune || true
  if git -C "$APP_DIR" show-ref --verify --quiet "refs/heads/$PREVIEW_BRANCH"; then
    git -C "$APP_DIR" worktree add "$PREVIEW_DIR" "$PREVIEW_BRANCH"
  else
    git -C "$APP_DIR" worktree add -b "$PREVIEW_BRANCH" "$PREVIEW_DIR" "$MAIN_BRANCH"
  fi
fi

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

echo "==> [5/7] Setting permissions & sudoers for service user ($SERVICE_USER)..."
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR" "$PREVIEW_DIR"
chmod a+rx "$APP_DIR" "$PREVIEW_DIR" "$PREVIEW_DIR/frontend" "$PREVIEW_DIR/frontend/dist" "$PREVIEW_DIR/backend/staticfiles" || true

cat > /etc/sudoers.d/pishkar-develop <<EOF
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl restart pishkar-backend, /bin/systemctl restart pishkar-preview, /bin/systemctl reload nginx, /usr/bin/systemctl restart pishkar-backend, /usr/bin/systemctl restart pishkar-preview, /usr/bin/systemctl reload nginx
EOF
chmod 440 /etc/sudoers.d/pishkar-develop

echo "==> [6/7] Installing pishkar-preview systemd service (and aligning pishkar-backend user)..."
sed "s|User=www-data|User=$SERVICE_USER|g; s|Group=www-data|Group=$SERVICE_USER|g; s|/opt/pishkar-preview|$PREVIEW_DIR|g; s|/opt/pishkar|$APP_DIR|g" \
  "$APP_DIR/deploy/pishkar-preview.service" > /etc/systemd/system/pishkar-preview.service

if [ -f /etc/systemd/system/pishkar-backend.service ]; then
  sed -i "s|^User=.*|User=$SERVICE_USER|; s|^Group=.*|Group=$SERVICE_USER|" /etc/systemd/system/pishkar-backend.service
fi

systemctl daemon-reload
systemctl enable --now pishkar-preview
systemctl restart pishkar-backend || true

echo "==> [7/7] Configuring Nginx /preview/ snippet..."
mkdir -p /etc/nginx/snippets
sed "s|/opt/pishkar-preview|$PREVIEW_DIR|g" "$APP_DIR/deploy/nginx-pishkar-preview.conf" > /etc/nginx/snippets/pishkar-preview.conf

for site in /etc/nginx/sites-available/pishkar /etc/nginx/sites-enabled/pishkar; do
  if [ -f "$site" ] && ! grep -q "pishkar-preview.conf" "$site"; then
    sed -i 's|location / {|include /etc/nginx/snippets/pishkar-preview.conf;\n\n    location / {|' "$site"
  fi
done

nginx -t
systemctl reload nginx

echo ""
echo "Done! /develop studio and /preview/ live preview are ready."
echo "Make sure your admin user has is_staff=True (or created via createsuperuser)."
