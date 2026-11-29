#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$APP_DIR/backend"
FRONTEND_DIR="$APP_DIR/frontend"
VENV_DIR="$BACKEND_DIR/.venv"
PYTHON_BIN="${PYTHON_BIN:-python3}"

if [ -f "$APP_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$APP_DIR/.env"
  set +a
elif [ -f "$BACKEND_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$BACKEND_DIR/.env"
  set +a
fi

echo "==> [1/6] Setting up Python virtualenv & backend dependencies..."
if [ ! -d "$VENV_DIR" ]; then
  "$PYTHON_BIN" -m venv "$VENV_DIR"
fi
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install -r "$BACKEND_DIR/requirements.txt"

echo "==> [2/6] Preparing writable media/data directories..."
mkdir -p "$BACKEND_DIR/data" "$BACKEND_DIR/media" "$BACKEND_DIR/staticfiles"

echo "==> [3/6] Running database migrations, seed fixtures, and collectstatic..."
cd "$BACKEND_DIR"
"$VENV_DIR/bin/python" manage.py migrate --noinput
"$VENV_DIR/bin/python" manage.py loaddata skill_categories job_categories
"$VENV_DIR/bin/python" manage.py collectstatic --noinput

echo "==> [4/6] Installing frontend packages & building production bundle..."
cd "$FRONTEND_DIR"
npm ci
VITE_API_BASE_URL=/api npm run build

echo "==> [5/6] Setting permissions for Nginx & www-data service..."
chmod a+rx "$APP_DIR" "$BACKEND_DIR" "$FRONTEND_DIR" "$FRONTEND_DIR/dist" "$BACKEND_DIR/staticfiles" || true
if id www-data >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ]; then
    chown -R www-data:www-data "$BACKEND_DIR/media" "$BACKEND_DIR/data"
  elif command -v sudo >/dev/null 2>&1; then
    sudo chown -R www-data:www-data "$BACKEND_DIR/media" "$BACKEND_DIR/data" || true
  fi
fi

echo "==> [6/6] Restarting systemd services if installed..."
if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files | grep -q "^pishkar-backend.service"; then
  if [ "$(id -u)" -eq 0 ]; then
    systemctl restart pishkar-backend
  else
    sudo systemctl restart pishkar-backend
  fi
  echo "Restarted pishkar-backend service."
else
  echo "Note: pishkar-backend.service not installed yet. Run deploy/setup_server.sh to configure Nginx & systemd."
fi

echo "Done! Bare-metal deployment build finished in $APP_DIR"
