import json
import logging
import os
import shutil
import subprocess
import time
import urllib.request
from pathlib import Path
from typing import Callable

from django.conf import settings

from apps.develop.services.git_ops import ensure_preview_worktree, get_changed_files
from apps.develop.services.shell import resolve_daphne_bin, resolve_npm_bin, resolve_python_bin, run_command

logger = logging.getLogger("apps.develop")


def _preview_backend_env(preview_dir: Path) -> dict[str, str]:
    env = os.environ.copy()
    data_dir = preview_dir / "backend" / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    sqlite_path = data_dir / "db.sqlite3"
    if not sqlite_path.exists():
        for candidate in (
            Path(settings.DEVELOP_REPO_DIR) / "backend" / "data" / "db.sqlite3",
            Path(settings.DEVELOP_REPO_DIR) / "backend" / "db.sqlite3",
        ):
            if candidate.exists():
                shutil.copy2(candidate, sqlite_path)
                break

    env.update(
        {
            "DJANGO_SETTINGS_MODULE": os.getenv("DJANGO_SETTINGS_MODULE", "config.settings.dev"),
            "DB_ENGINE": "sqlite",
            "SQLITE_PATH": str(sqlite_path),
            "STATIC_URL": "/preview/static/",
            "MEDIA_URL": "/preview/media/",
            "JWT_REFRESH_COOKIE_PATH": "/preview/api/auth/",
            "JWT_REFRESH_COOKIE_NAME": "preview_refresh_token",
        }
    )
    return env


def _ensure_preview_node_modules(
    repo_frontend: Path,
    preview_frontend: Path,
    package_changed: bool,
    log_cb: Callable[[str], None] | None = None,
) -> None:
    preview_modules = preview_frontend / "node_modules"
    repo_modules = repo_frontend / "node_modules"
    npm_bin = resolve_npm_bin()

    if package_changed:
        if preview_modules.is_symlink():
            preview_modules.unlink()
        if log_cb:
            log_cb("نصب وابستگی‌های جدید فرانت‌اند در محیط پیش‌نمایش...")
        run_command([npm_bin, "install"], cwd=preview_frontend, timeout=300)
        return

    if preview_modules.exists():
        return

    if repo_modules.exists():
        try:
            preview_modules.symlink_to(repo_modules, target_is_directory=True)
            return
        except OSError:
            pass

    if log_cb:
        log_cb("نصب پکیج‌های فرانت‌اند در محیط پیش‌نمایش...")
    run_command([npm_bin, "ci"], cwd=preview_frontend, timeout=300)


def check_preview_health(port: int | None = None) -> bool:
    target_port = port or settings.DEVELOP_PREVIEW_PORT
    url = f"http://127.0.0.1:{target_port}/api/health/"
    try:
        with urllib.request.urlopen(url, timeout=2) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                return data.get("status") == "ok"
    except Exception:
        return False
    return False


def _restart_preview_backend(preview_dir: Path, log_cb: Callable[[str], None] | None = None) -> bool:
    service_name = settings.DEVELOP_PREVIEW_SERVICE
    port = settings.DEVELOP_PREVIEW_PORT
    if os.name == "posix" and service_name:
        res = run_command(
            ["sudo", "-n", "systemctl", "restart", service_name],
            cwd=preview_dir,
            check=False,
            timeout=30,
        )
        if res.returncode == 0:
            for _ in range(15):
                if check_preview_health(port):
                    return True
                time.sleep(0.5)
            status_res = run_command(
                ["sudo", "-n", "systemctl", "status", service_name, "--no-pager", "-n", "12"],
                cwd=preview_dir,
                check=False,
                timeout=10,
            )
            if log_cb:
                log_cb((status_res.stdout or status_res.stderr or "سرور پیش‌نمایش روی پورت 8001 پاسخ نداد.").strip())
            return check_preview_health(port)
        if log_cb:
            log_cb(f"خطای systemctl ({res.returncode}): {(res.stderr or res.stdout or '').strip()}")

    # Local fallback (Windows or WSL without systemd service installed yet)
    backend_dir = preview_dir / "backend"
    repo_backend = Path(settings.DEVELOP_REPO_DIR) / "backend"
    pid_file = backend_dir / "data" / "preview_daphne.pid"
    if pid_file.exists():
        try:
            old_pid = int(pid_file.read_text(encoding="utf-8").strip())
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(old_pid), "/F"], capture_output=True, check=False)
            else:
                os.kill(old_pid, 15)
                time.sleep(0.5)
        except Exception:
            pass

    daphne_bin = resolve_daphne_bin(backend_dir, fallback_dir=repo_backend)
    env = _preview_backend_env(preview_dir)
    if daphne_bin:
        cmd = [daphne_bin, "-b", "127.0.0.1", "-p", str(port), "config.asgi:application"]
    else:
        py_bin = resolve_python_bin(backend_dir, fallback_dir=repo_backend)
        cmd = [py_bin, "-m", "daphne", "-b", "127.0.0.1", "-p", str(port), "config.asgi:application"]

    if log_cb:
        log_cb(f"راه‌اندازی سرور پیش‌نمایش روی پورت {port}...")
    log_path = backend_dir / "data" / "preview_server.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as log_f:
        proc = subprocess.Popen(
            cmd,
            cwd=str(backend_dir),
            env=env,
            stdout=log_f,
            stderr=subprocess.STDOUT,
            start_new_session=(os.name != "nt"),
        )
        pid_file.write_text(str(proc.pid), encoding="utf-8")

    for _ in range(15):
        if check_preview_health(port):
            return True
        time.sleep(0.5)
    return check_preview_health(port)


def rebuild_and_restart_preview(
    force_frontend: bool = False,
    force_backend: bool = False,
    log_cb: Callable[[str], None] | None = None,
) -> dict:
    """Build preview frontend/backend as needed and ensure the preview server is live."""
    repo_dir = Path(settings.DEVELOP_REPO_DIR)
    preview_dir = ensure_preview_worktree()
    changed = get_changed_files(preview_dir)
    changed_paths = {item["path"] for item in changed}

    frontend_dist_index = preview_dir / "frontend" / "dist" / "index.html"
    frontend_changed = any(item["scope"] == "frontend" for item in changed)
    package_changed = any(
        p in changed_paths for p in ("frontend/package.json", "frontend/package-lock.json")
    )

    if force_frontend or frontend_changed or not frontend_dist_index.exists():
        preview_frontend = preview_dir / "frontend"
        _ensure_preview_node_modules(
            repo_dir / "frontend",
            preview_frontend,
            package_changed=package_changed,
            log_cb=log_cb,
        )
        if log_cb:
            log_cb("در حال بیلد فرانت‌اند پیش‌نمایش...")
        npm_bin = resolve_npm_bin()
        run_command(
            [npm_bin, "run", "build"],
            cwd=preview_frontend,
            env={
                "VITE_BASE_PATH": "/preview/",
                "VITE_API_BASE_URL": "/preview/api",
                "VITE_WS_BASE_PREFIX": "/preview",
            },
            timeout=300,
        )

    backend_changed = any(item["scope"] == "backend" for item in changed)
    if force_backend or backend_changed or not check_preview_health():
        preview_backend = preview_dir / "backend"
        repo_backend = repo_dir / "backend"
        py_bin = resolve_python_bin(preview_backend, fallback_dir=repo_backend)
        env = _preview_backend_env(preview_dir)

        if log_cb:
            log_cb("اجرای migrate و collectstatic برای پیش‌نمایش...")
        run_command([py_bin, "manage.py", "migrate", "--noinput"], cwd=preview_backend, env=env, timeout=120)
        run_command(
            [py_bin, "manage.py", "collectstatic", "--noinput"],
            cwd=preview_backend,
            env=env,
            timeout=120,
        )
        healthy = _restart_preview_backend(preview_dir, log_cb=log_cb)
    else:
        healthy = True

    return {
        "preview_url": settings.DEVELOP_PREVIEW_PUBLIC_PATH,
        "healthy": healthy,
        "changed_files": changed,
    }
