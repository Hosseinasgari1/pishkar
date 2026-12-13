#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$APP_DIR/backend"
FRONTEND_DIR="$APP_DIR/frontend"
VENV_DIR="$BACKEND_DIR/.venv"
PYTHON_BIN="${PYTHON_BIN:-python3}"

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

echo "==> [5/6] Setting permissions for Nginx & backend service..."
chmod a+rx "$APP_DIR" "$BACKEND_DIR" "$FRONTEND_DIR" "$FRONTEND_DIR/dist" "$BACKEND_DIR/staticfiles" || true
BACKEND_SVC_USER="www-data"
if command -v systemctl >/dev/null 2>&1 && systemctl cat pishkar-backend.service >/dev/null 2>&1; then
  DETECTED_SVC_USER="$(systemctl show -p User --value pishkar-backend 2>/dev/null || true)"
  if [ -n "$DETECTED_SVC_USER" ]; then
    BACKEND_SVC_USER="$DETECTED_SVC_USER"
  fi
fi
if id "$BACKEND_SVC_USER" >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ]; then
    chown -R "$BACKEND_SVC_USER:$BACKEND_SVC_USER" "$APP_DIR"
    if [ -d "${APP_DIR}-preview" ]; then
      chown -R "$BACKEND_SVC_USER:$BACKEND_SVC_USER" "${APP_DIR}-preview"
    fi
  elif command -v sudo >/dev/null 2>&1; then
    sudo chown -R "$BACKEND_SVC_USER:$BACKEND_SVC_USER" "$BACKEND_DIR/media" "$BACKEND_DIR/data" "$BACKEND_DIR/staticfiles" "$FRONTEND_DIR/dist" "$FRONTEND_DIR/node_modules" || true
  fi
fi

echo "==> [6/6] Restarting backend service..."
if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1 && systemctl cat pishkar-backend.service >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ]; then
    systemctl restart pishkar-backend
  else
    sudo systemctl restart pishkar-backend
  fi
  echo "Restarted pishkar-backend service."
elif [ -f "$BACKEND_DIR/data/daphne.pid" ] || [ -f "$BACKEND_DIR/data/gunicorn.pid" ] || [ -f /run/pishkar-gunicorn.pid ] || pgrep -f "config\.(wsgi|asgi):application" >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ]; then
    pkill -f "config.wsgi:application" || true
    pkill -f "config.asgi:application" || true
    sleep 1
    if id www-data >/dev/null 2>&1; then
      su -s /bin/sh www-data -c "cd '$BACKEND_DIR' && nohup '$VENV_DIR/bin/daphne' -b 127.0.0.1 -p 8000 config.asgi:application >/tmp/pishkar-daphne.log 2>&1 & echo \$! > '$BACKEND_DIR/data/daphne.pid'"
    else
      sh -c "cd '$BACKEND_DIR' && nohup '$VENV_DIR/bin/daphne' -b 127.0.0.1 -p 8000 config.asgi:application >/tmp/pishkar-daphne.log 2>&1 & echo \$! > '$BACKEND_DIR/data/daphne.pid'"
    fi
  else
    sudo pkill -f "config.wsgi:application" || true
    sudo pkill -f "config.asgi:application" || true
    sleep 1
    if id www-data >/dev/null 2>&1; then
      sudo su -s /bin/sh www-data -c "cd '$BACKEND_DIR' && nohup '$VENV_DIR/bin/daphne' -b 127.0.0.1 -p 8000 config.asgi:application >/tmp/pishkar-daphne.log 2>&1 & echo \$! > '$BACKEND_DIR/data/daphne.pid'"
    else
      sudo sh -c "cd '$BACKEND_DIR' && nohup '$VENV_DIR/bin/daphne' -b 127.0.0.1 -p 8000 config.asgi:application >/tmp/pishkar-daphne.log 2>&1 & echo \$! > '$BACKEND_DIR/data/daphne.pid'"
    fi
  fi
  echo "Restarted Daphne ASGI daemon."
else
  echo "Note: pishkar-backend.service not installed yet. Run deploy/setup_server.sh to configure Nginx & systemd."
fi

echo "Done! Bare-metal deployment build finished in $APP_DIR"
