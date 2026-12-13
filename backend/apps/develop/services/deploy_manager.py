import json
import logging
import os
import subprocess
import threading
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from apps.develop.models import DevelopDeployment, DevelopMessage, DevelopWorkspace
from apps.develop.services.events import broadcast_develop_event
from apps.develop.services.git_ops import (
    ensure_preview_worktree,
    get_changed_files,
    get_commit_info,
    reset_preview_to_main,
)
from apps.develop.services.preview_manager import rebuild_and_restart_preview
from apps.develop.services.shell import resolve_npm_bin, resolve_python_bin, run_command

logger = logging.getLogger("apps.develop")


def _write_deploy_state(payload: dict) -> None:
    state_file = Path(settings.DEVELOP_STATE_FILE)
    state_file.parent.mkdir(parents=True, exist_ok=True)
    state_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def read_deploy_state() -> dict | None:
    state_file = Path(settings.DEVELOP_STATE_FILE)
    if not state_file.exists():
        return None
    try:
        return json.loads(state_file.read_text(encoding="utf-8"))
    except Exception:
        return None


def _build_and_migrate_production(repo_dir: Path, log_lines: list[str]) -> None:
    frontend_dir = repo_dir / "frontend"
    backend_dir = repo_dir / "backend"
    npm_bin = resolve_npm_bin()
    py_bin = resolve_python_bin(backend_dir)

    log_lines.append("==> بیلد فرانت‌اند نسخه اصلی (production)...")
    run_command(
        [npm_bin, "run", "build"],
        cwd=frontend_dir,
        env={
            "VITE_BASE_PATH": "/",
            "VITE_API_BASE_URL": "/api",
            "VITE_WS_BASE_PREFIX": "",
        },
        timeout=300,
    )

    log_lines.append("==> اجرای migrate و collectstatic برای نسخه اصلی...")
    run_command([py_bin, "manage.py", "migrate", "--noinput"], cwd=backend_dir, timeout=120)
    run_command([py_bin, "manage.py", "collectstatic", "--noinput"], cwd=backend_dir, timeout=120)


def _trigger_detached_main_restart(log_lines: list[str]) -> None:
    service_name = settings.DEVELOP_MAIN_SERVICE
    if os.name != "posix" or not service_name:
        log_lines.append("==> محیط غیرsystemd: بیلد تکمیل شد (در صورت نیاز سرور بک‌اند را دستی ری‌استارت کنید).")
        return

    cmd = (
        f"sleep 1.2 && sudo -n systemctl restart {service_name} && "
        "(sudo -n systemctl reload nginx || true)"
    )
    subprocess.Popen(
        ["nohup", "sh", "-c", cmd],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    log_lines.append(f"==> دستور راه‌اندازی مجدد سرویس {service_name} و Nginx صادر شد.")


def _deploy_worker(workspace_id: int, deployment_id: int, user_label: str) -> None:
    workspace = DevelopWorkspace.objects.get(id=workspace_id)
    deployment = DevelopDeployment.objects.get(id=deployment_id)
    repo_dir = Path(settings.DEVELOP_REPO_DIR)
    preview_dir = ensure_preview_worktree()
    main_branch = settings.DEVELOP_MAIN_BRANCH
    preview_branch = settings.DEVELOP_PREVIEW_BRANCH
    log_lines: list[str] = []

    def push_log(line: str, status_val: str = DevelopDeployment.Status.RUNNING) -> None:
        log_lines.append(line)
        log_text = "\n".join(log_lines)
        DevelopDeployment.objects.filter(id=deployment.id).update(status=status_val, log=log_text)
        _write_deploy_state(
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": status_val,
                "log": log_text,
                "updated_at": timezone.now().isoformat(),
            }
        )
        broadcast_develop_event(
            "deploy_update",
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": status_val,
                "log": log_text,
            },
        )

    try:
        push_log("==> بررسی و اعتبارسنجی پیش از انتشار در محیط پیش‌نمایش...")
        changed_preview = get_changed_files(preview_dir)
        if any(item["scope"] == "frontend" for item in changed_preview):
            push_log("==> بررسی TypeScript و بیلد فرانت‌اند پیش‌نمایش (tsc -b && vite build)...")
            run_command(
                [resolve_npm_bin(), "run", "build"],
                cwd=preview_dir / "frontend",
                env={
                    "VITE_BASE_PATH": "/preview/",
                    "VITE_API_BASE_URL": "/preview/api",
                    "VITE_WS_BASE_PREFIX": "/preview",
                },
                timeout=300,
            )
        if any(item["scope"] == "backend" for item in changed_preview):
            push_log("==> بررسی سلامت پیکربندی بک‌اند پیش‌نمایش (manage.py check)...")
            preview_backend = preview_dir / "backend"
            py_bin = resolve_python_bin(preview_backend, fallback_dir=repo_dir / "backend")
            run_command([py_bin, "manage.py", "check"], cwd=preview_backend, timeout=120)

        push_log("==> بررسی تغییرات محیط پیش‌نمایش...")
        dirty_preview = run_command(
            ["git", "-c", "safe.directory=*", "status", "--porcelain"],
            cwd=preview_dir,
            check=False,
        ).stdout.strip()
        if dirty_preview:
            push_log(f"==> ثبت تغییرات پیش‌نمایش در شاخه {preview_branch}...")
            run_command(["git", "-c", "safe.directory=*", "add", "-A"], cwd=preview_dir)
            run_command(
                [
                    "git",
                    "-c",
                    "safe.directory=*",
                    "-c",
                    "user.name=Pishkar Develop",
                    "-c",
                    "user.email=develop@pishkar.local",
                    "commit",
                    "-m",
                    f"develop: snapshot by {user_label}",
                ],
                cwd=preview_dir,
            )

        dirty_main = run_command(
            ["git", "-c", "safe.directory=*", "status", "--porcelain"],
            cwd=repo_dir,
            check=False,
        ).stdout.strip()
        if dirty_main:
            raise RuntimeError(
                "مخزن اصلی (production) تغییرات ثبت‌نشده دارد و امکان merge خودکار نیست:\n" + dirty_main
            )

        push_log(f"==> انتقال تغییرات به شاخه اصلی ({main_branch})...")
        run_command(["git", "-c", "safe.directory=*", "checkout", main_branch], cwd=repo_dir)
        ahead = run_command(
            ["git", "-c", "safe.directory=*", "rev-list", "--count", f"{main_branch}..{preview_branch}"],
            cwd=repo_dir,
        ).stdout.strip()
        if ahead != "0":
            run_command(
                [
                    "git",
                    "-c",
                    "safe.directory=*",
                    "-c",
                    "user.name=Pishkar Develop",
                    "-c",
                    "user.email=develop@pishkar.local",
                    "merge",
                    "--no-ff",
                    preview_branch,
                    "-m",
                    f"Deploy /develop changes by {user_label}",
                ],
                cwd=repo_dir,
            )

        target_commit = get_commit_info(repo_dir, "HEAD")["sha"]
        DevelopDeployment.objects.filter(id=deployment.id).update(target_commit=target_commit)

        _build_and_migrate_production(repo_dir, log_lines)
        push_log("==> بیلد نهایی با موفقیت انجام شد.")

        # Ensure workspace goes idle before restarting backend
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            last_error="",
        )
        DevelopMessage.objects.create(
            workspace=workspace,
            role=DevelopMessage.Role.SYSTEM,
            content=f"🚀 نسخه جدید با موفقیت روی سایت اصلی منتشر شد (commit `{target_commit[:7]}`).",
            status=DevelopMessage.Status.DONE,
        )
        DevelopDeployment.objects.filter(id=deployment.id).update(
            status=DevelopDeployment.Status.SUCCEEDED,
            target_commit=target_commit,
            summary=f"انتشار موفق به {target_commit[:7]}",
            log="\n".join(log_lines),
            finished_at=timezone.now(),
        )
        _trigger_detached_main_restart(log_lines)
        push_log("==> انتشار کامل شد.", status_val=DevelopDeployment.Status.SUCCEEDED)
    except Exception as exc:
        logger.exception("Deploy failed")
        err = str(exc)
        log_lines.append(f"❌ خطا در انتشار: {err}")
        DevelopDeployment.objects.filter(id=deployment.id).update(
            status=DevelopDeployment.Status.FAILED,
            log="\n".join(log_lines),
            summary=err[:300],
            finished_at=timezone.now(),
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            last_error=err,
        )
        broadcast_develop_event(
            "deploy_update",
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": DevelopDeployment.Status.FAILED,
                "log": "\n".join(log_lines),
                "error": err,
            },
        )


def start_deploy(workspace: DevelopWorkspace, user) -> DevelopDeployment:
    workspace.refresh_from_db()
    if workspace.status != DevelopWorkspace.Status.IDLE:
        raise RuntimeError("فضای توسعه در حال حاضر مشغول عملیات دیگری است.")

    repo_dir = Path(settings.DEVELOP_REPO_DIR)
    preview_dir = ensure_preview_worktree()
    changed = get_changed_files(preview_dir)
    if not changed:
        raise RuntimeError("هیچ تغییر جدیدی بین نسخه پیش‌نمایش و نسخه اصلی وجود ندارد.")

    previous_commit = get_commit_info(repo_dir, settings.DEVELOP_MAIN_BRANCH)["sha"]
    DevelopWorkspace.objects.filter(id=workspace.id).update(
        status=DevelopWorkspace.Status.DEPLOYING,
        last_error="",
    )
    deployment = DevelopDeployment.objects.create(
        workspace=workspace,
        triggered_by=user,
        action=DevelopDeployment.Action.DEPLOY,
        status=DevelopDeployment.Status.RUNNING,
        previous_commit=previous_commit,
    )
    broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.DEPLOYING})

    thread = threading.Thread(
        target=_deploy_worker,
        args=(workspace.id, deployment.id, user.username),
        daemon=True,
    )
    thread.start()
    return deployment


def _rollback_worker(workspace_id: int, deployment_id: int, target_commit: str, user_label: str) -> None:
    workspace = DevelopWorkspace.objects.get(id=workspace_id)
    deployment = DevelopDeployment.objects.get(id=deployment_id)
    repo_dir = Path(settings.DEVELOP_REPO_DIR)
    preview_dir = ensure_preview_worktree()
    main_branch = settings.DEVELOP_MAIN_BRANCH
    log_lines: list[str] = []

    def push_log(line: str, status_val: str = DevelopDeployment.Status.RUNNING) -> None:
        log_lines.append(line)
        log_text = "\n".join(log_lines)
        DevelopDeployment.objects.filter(id=deployment.id).update(status=status_val, log=log_text)
        _write_deploy_state(
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": status_val,
                "log": log_text,
                "updated_at": timezone.now().isoformat(),
            }
        )
        broadcast_develop_event(
            "deploy_update",
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": status_val,
                "log": log_text,
            },
        )

    try:
        push_log(f"==> بازگشت نسخه اصلی ({main_branch}) به commit {target_commit[:7]}...")
        run_command(["git", "-c", "safe.directory=*", "checkout", main_branch], cwd=repo_dir)
        run_command(["git", "-c", "safe.directory=*", "reset", "--hard", target_commit], cwd=repo_dir)

        push_log("==> همگام‌سازی محیط پیش‌نمایش با نسخه بازگشتی...")
        reset_preview_to_main(preview_dir, main_branch=main_branch)

        _build_and_migrate_production(repo_dir, log_lines)
        rebuild_and_restart_preview(force_frontend=True, force_backend=True)

        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            last_error="",
        )
        DevelopMessage.objects.create(
            workspace=workspace,
            role=DevelopMessage.Role.SYSTEM,
            content=f"↩️ نسخه سایت توسط {user_label} به commit `{target_commit[:7]}` بازگردانده شد.",
            status=DevelopMessage.Status.DONE,
        )
        DevelopDeployment.objects.filter(id=deployment.id).update(
            status=DevelopDeployment.Status.SUCCEEDED,
            summary=f"بازگشت موفق به {target_commit[:7]}",
            log="\n".join(log_lines),
            finished_at=timezone.now(),
        )
        _trigger_detached_main_restart(log_lines)
        push_log("==> بازگشت نسخه کامل شد.", status_val=DevelopDeployment.Status.SUCCEEDED)
    except Exception as exc:
        logger.exception("Rollback failed")
        err = str(exc)
        log_lines.append(f"❌ خطا در بازگشت نسخه: {err}")
        DevelopDeployment.objects.filter(id=deployment.id).update(
            status=DevelopDeployment.Status.FAILED,
            log="\n".join(log_lines),
            summary=err[:300],
            finished_at=timezone.now(),
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            last_error=err,
        )
        broadcast_develop_event(
            "deploy_update",
            {
                "deployment_id": deployment.id,
                "action": deployment.action,
                "status": DevelopDeployment.Status.FAILED,
                "log": "\n".join(log_lines),
                "error": err,
            },
        )


def start_rollback(workspace: DevelopWorkspace, user, target_commit: str) -> DevelopDeployment:
    workspace.refresh_from_db()
    if workspace.status != DevelopWorkspace.Status.IDLE:
        raise RuntimeError("فضای توسعه در حال حاضر مشغول عملیات دیگری است.")

    repo_dir = Path(settings.DEVELOP_REPO_DIR)
    # Validate target_commit exists in git history
    verify = run_command(
        ["git", "-c", "safe.directory=*", "rev-parse", "--verify", f"{target_commit}^{{commit}}"],
        cwd=repo_dir,
        check=False,
    )
    if verify.returncode != 0:
        raise RuntimeError("شناسه commit انتخاب‌شده در مخزن معتبر نیست.")
    resolved_sha = verify.stdout.strip()
    previous_commit = get_commit_info(repo_dir, settings.DEVELOP_MAIN_BRANCH)["sha"]

    DevelopWorkspace.objects.filter(id=workspace.id).update(
        status=DevelopWorkspace.Status.ROLLING_BACK,
        last_error="",
    )
    deployment = DevelopDeployment.objects.create(
        workspace=workspace,
        triggered_by=user,
        action=DevelopDeployment.Action.ROLLBACK,
        status=DevelopDeployment.Status.RUNNING,
        previous_commit=previous_commit,
        target_commit=resolved_sha,
    )
    broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.ROLLING_BACK})

    thread = threading.Thread(
        target=_rollback_worker,
        args=(workspace.id, deployment.id, resolved_sha, user.username),
        daemon=True,
    )
    thread.start()
    return deployment
