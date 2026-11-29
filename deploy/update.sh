#!/usr/bin/env bash
set -euo pipefail

# Pull latest changes from Git and redeploy the bare-metal Pishkar server.
# Usage:
#   sudo bash deploy/update.sh
#   sudo bash deploy/update.sh --force
#   sudo bash deploy/update.sh --branch main

usage() {
  cat <<'EOF'
Usage: update.sh [--force] [--branch <name>] [--remote <name>]

Options:
  --force            Rebuild and restart even if Git is already up to date.
  --branch <name>    Git branch to pull (default: main).
  --remote <name>    Git remote to pull from (default: origin).
  -h, --help         Show this help message.
EOF
}

detect_health_url() {
  if [ -n "${HEALTH_URL:-}" ]; then
    printf '%s\n' "$HEALTH_URL"
    return
  fi

  local nginx_conf=""
  for candidate in /etc/nginx/sites-enabled/pishkar /etc/nginx/sites-available/pishkar /etc/nginx/conf.d/pishkar.conf; do
    if [ -f "$candidate" ]; then
      nginx_conf="$candidate"
      break
    fi
  done

  if [ -n "$nginx_conf" ]; then
    local listen_port
    listen_port="$(grep -E '^\s*listen\s+[0-9]+' "$nginx_conf" | head -n1 | sed -E 's/^\s*listen\s+([0-9]+).*/\1/' || true)"
    if [ -n "$listen_port" ]; then
      printf 'http://127.0.0.1:%s/api/health/\n' "$listen_port"
      return
    fi
  fi

  printf 'http://127.0.0.1:8000/api/health/\n'
}

ensure_safe_directory() {
  local repo_dir="$1"
  if ! git config --global --get-all safe.directory 2>/dev/null | grep -Fxq "$repo_dir"; then
    git config --global --add safe.directory "$repo_dir"
  fi
}

main() {
  local app_dir branch remote force
  app_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  branch="${BRANCH:-main}"
  remote="${REMOTE:-origin}"
  force="${FORCE:-0}"

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --force|-f)
        force=1
        shift
        ;;
      --branch|-b)
        [ "$#" -ge 2 ] || { echo "ERROR: --branch requires a value." >&2; exit 2; }
        branch="$2"
        shift 2
        ;;
      --remote|-r)
        [ "$#" -ge 2 ] || { echo "ERROR: --remote requires a value." >&2; exit 2; }
        remote="$2"
        shift 2
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        echo "ERROR: Unknown option: $1" >&2
        usage >&2
        exit 2
        ;;
    esac
  done

  if [ ! -d "$app_dir/.git" ]; then
    echo "ERROR: $app_dir is not a Git repository." >&2
    exit 1
  fi

  # Prevent concurrent update runs (e.g. manual run overlapping with a timer/cron).
  local lock_file="/tmp/pishkar-update.lock"
  if [ -w /run/lock ] 2>/dev/null; then
    lock_file="/run/lock/pishkar-update.lock"
  fi
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$lock_file"
    if ! flock -n 9; then
      echo "Another update is already running. Exiting."
      exit 0
    fi
  fi

  ensure_safe_directory "$app_dir"

  if [ -n "$(git -C "$app_dir" status --porcelain)" ]; then
    echo "ERROR: Working tree in $app_dir has uncommitted changes. Commit, stash, or clean them first." >&2
    git -C "$app_dir" status --short >&2
    exit 1
  fi

  echo "==> [1/4] Fetching $remote/$branch in $app_dir..."
  git -C "$app_dir" fetch --prune "$remote" "$branch"

  local local_rev remote_rev
  local_rev="$(git -C "$app_dir" rev-parse HEAD)"
  remote_rev="$(git -C "$app_dir" rev-parse "${remote}/${branch}")"

  if [ "$local_rev" = "$remote_rev" ] && [ "$force" != "1" ]; then
    echo "Already up to date at ${local_rev:0:7}. Use --force to rebuild anyway."
    exit 0
  fi

  echo "==> [2/4] Updating code (${local_rev:0:7} -> ${remote_rev:0:7})..."
  git -C "$app_dir" checkout "$branch" >/dev/null 2>&1 || true
  git -C "$app_dir" pull --ff-only "$remote" "$branch"

  echo "==> [3/4] Running deployment build & service restart..."
  bash "$app_dir/deploy/deploy.sh"

  if command -v nginx >/dev/null 2>&1 && systemctl is-active --quiet nginx 2>/dev/null; then
    if nginx -t >/dev/null 2>&1; then
      systemctl reload nginx
    fi
  fi

  echo "==> [4/4] Verifying health endpoint..."
  local health_url health_ok
  health_url="$(detect_health_url)"
  health_ok=0
  for _i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS "$health_url" >/dev/null 2>&1; then
      health_ok=1
      break
    fi
    sleep 1
  done

  if [ "$health_ok" = "1" ]; then
    echo "Update complete! Live at $health_url (${remote_rev:0:7})"
  else
    echo "WARNING: Update finished, but health check failed at $health_url" >&2
    echo "Check logs: sudo journalctl -u pishkar-backend -n 50 --no-pager" >&2
    exit 1
  fi
}

main "$@"
