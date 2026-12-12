import glob
import json
import logging
import os
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

from django.conf import settings
from django.utils import timezone

from apps.develop.models import DevelopMessage, DevelopWorkspace
from apps.develop.services.events import broadcast_develop_event
from apps.develop.services.git_ops import ensure_preview_worktree, get_changed_files
from apps.develop.services.preview_manager import rebuild_and_restart_preview

logger = logging.getLogger("apps.develop")

_WORKSPACE_LOCK = threading.Lock()

DEFAULT_MODELS = [
    {"id": "gemini-4-hydrogen-high", "label": "Gemini 4 Hydrogen (High)"},
    {"id": "gemini-4-hydrogen-medium", "label": "Gemini 4 Hydrogen (Medium)"},
    {"id": "gemini-4-hydrogen-low", "label": "Gemini 4 Hydrogen (Low)"},
]


def _probe_local_proxy() -> str:
    if os.name != "posix":
        return ""
    try:
        with socket.create_connection(("127.0.0.1", 12082), timeout=0.4):
            return "http://127.0.0.1:12082"
    except OSError:
        return ""


def _detect_agy_home(current_home: Path) -> str:
    configured = getattr(settings, "DEVELOP_AGY_HOME", "").strip()
    if configured:
        return configured
    if (current_home / ".gemini" / "antigravity-cli").exists():
        return str(current_home)
    if os.name == "posix":
        for match in sorted(glob.glob("/home/*/.gemini/antigravity-cli")):
            return str(Path(match).parent.parent)
    return ""


def _build_agy_env() -> dict[str, str]:
    """Build environment variables for Antigravity CLI including proxy and HOME overrides."""
    env = os.environ.copy()
    proxy = (
        getattr(settings, "DEVELOP_AGY_PROXY", "").strip()
        or env.get("HTTPS_PROXY")
        or env.get("HTTP_PROXY")
        or env.get("ALL_PROXY")
        or _probe_local_proxy()
    ).strip()
    if proxy:
        env["HTTPS_PROXY"] = proxy
        env["HTTP_PROXY"] = proxy
        env["https_proxy"] = proxy
        env["http_proxy"] = proxy

    agy_home = _detect_agy_home(Path.home())
    if agy_home:
        env["HOME"] = agy_home
    return env


def find_agy_binary() -> str:
    """Locate the Antigravity CLI binary (prefer native Linux `agy`, fallback to `agy.exe`)."""
    configured = getattr(settings, "DEVELOP_AGY_BIN", "").strip()
    if configured:
        return configured

    for candidate_path in ("/usr/local/bin/agy", str(Path.home() / ".local" / "bin" / "agy")):
        if Path(candidate_path).exists():
            return candidate_path

    for candidate_name in ("agy", "agy.exe"):
        found = shutil.which(candidate_name)
        if found:
            return found

    win_local = Path.home() / "AppData" / "Local" / "agy" / "bin" / "agy.exe"
    if win_local.exists():
        return str(win_local)

    if os.name == "posix":
        for pattern in (
            "/mnt/c/Users/*/.gemini/bin/agy.exe",
            "/mnt/c/Users/*/AppData/Local/agy/bin/agy.exe",
        ):
            for match in glob.glob(pattern):
                if Path(match).exists():
                    return match

    raise FileNotFoundError(
        "دستور Antigravity CLI (`agy`) روی سرور پیدا نشد. مسیر آن را در DEVELOP_AGY_BIN تنظیم کنید."
    )


def list_agy_models() -> dict[str, Any]:
    """Fetch available models via `agy models` (with proxy support and sign-in check)."""
    try:
        agy_bin = find_agy_binary()
    except FileNotFoundError as exc:
        return {"models": DEFAULT_MODELS, "signed_in": False, "error": str(exc)}

    try:
        proc = subprocess.run(
            [agy_bin, "models"],
            env=_build_agy_env(),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
            check=False,
        )
        combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        if "please sign in" in combined.lower():
            return {
                "models": DEFAULT_MODELS,
                "signed_in": False,
                "error": "حساب agy CLI روی سرور لاگین نشده است. دستور `agy login --no-browser` را در SSH اجرا کنید.",
            }
        models: list[dict[str, str]] = []
        for raw_line in (proc.stdout or "").splitlines():
            line = raw_line.strip()
            if not line or line.lower().startswith("fetching"):
                continue
            if "\t" in line:
                model_id, label = line.split("\t", 1)
                models.append({"id": model_id.strip(), "label": label.strip()})
            elif " " in line and not line.startswith("-"):
                parts = line.split(None, 1)
                models.append({"id": parts[0].strip(), "label": parts[1].strip()})
        if models:
            return {"models": models, "signed_in": True, "error": ""}
        if proc.returncode != 0:
            return {
                "models": DEFAULT_MODELS,
                "signed_in": False,
                "error": (proc.stderr or proc.stdout or "خطا در دریافت لیست مدل‌های agy").strip()[:300],
            }
        return {"models": DEFAULT_MODELS, "signed_in": True, "error": ""}
    except Exception as exc:
        return {"models": DEFAULT_MODELS, "signed_in": False, "error": str(exc)}


def _resolve_cwd_for_agy(agy_bin: str, preview_dir: Path) -> str:
    if os.name == "posix" and agy_bin.lower().endswith(".exe"):
        try:
            res = subprocess.run(
                ["wslpath", "-w", str(preview_dir)],
                capture_output=True,
                text=True,
                check=True,
            )
            win_path = res.stdout.strip()
            if win_path:
                return win_path
        except Exception:
            pass
    return str(preview_dir)


def _build_agent_prompt(user_prompt: str, preview_dir: Path, preview_link: str) -> str:
    return (
        "You are editing the isolated LIVE PREVIEW workspace of the Pishkar project.\n"
        f"- Workspace directory: {preview_dir}\n"
        "- Apply the requested changes cleanly to this preview workspace (frontend and/or backend).\n"
        "- Do NOT edit files outside this workspace, and do NOT restart production services or run git push.\n"
        "- The platform will automatically rebuild and restart the isolated live preview after you finish.\n"
        f"- After finishing, provide a concise summary in Persian (فارسی) of what you changed and mention that the user can test it live via {preview_link}.\n\n"
        "User request:\n"
        f"{user_prompt}"
    )


def _upsert_step(steps: list[dict[str, Any]], step_item: dict[str, Any]) -> list[dict[str, Any]]:
    step_id = step_item["id"]
    for idx, existing in enumerate(steps):
        if existing.get("id") == step_id:
            updated = {**existing, **step_item}
            steps[idx] = updated
            return steps
    steps.append(step_item)
    return steps


def _format_step_title(step_type: str, step_data: dict[str, Any]) -> str:
    labels = {
        "thought": "تحلیل و برنامه‌ریزی",
        "planner_response": "برنامه‌ریزی",
        "tool_call": "اجرای ابزار",
        "code_action": "ویرایش کد",
        "run_command": "اجرای دستور",
        "view_file": "بررسی فایل",
        "grep_search": "جستجو در کد",
    }
    tool_name = (
        step_data.get("tool_name")
        or step_data.get("name")
        or step_data.get("tool")
        or ""
    )
    base = labels.get(step_type, step_type or "گام اجرا")
    return f"{base}: {tool_name}" if tool_name else base


def _run_prompt_worker(
    workspace_id: int,
    user_message_id: int,
    assistant_message_id: int,
    prompt_text: str,
    model_id: str = "",
) -> None:
    workspace = DevelopWorkspace.objects.get(id=workspace_id)
    assistant_msg = DevelopMessage.objects.get(id=assistant_message_id)
    steps: list[dict[str, Any]] = []
    content_parts: list[str] = []
    preview_url = settings.DEVELOP_PREVIEW_PUBLIC_PATH or "/"
    start_ts = time.monotonic()

    def push_step(step_item: dict[str, Any]) -> None:
        _upsert_step(steps, step_item)
        DevelopMessage.objects.filter(id=assistant_msg.id).update(steps=steps, updated_at=timezone.now())
        broadcast_develop_event(
            "step_update",
            {
                "message_id": assistant_msg.id,
                "step": step_item,
                "steps": steps,
            },
        )

    try:
        preview_dir = ensure_preview_worktree()
        agy_bin = find_agy_binary()
        agy_cwd = _resolve_cwd_for_agy(agy_bin, preview_dir)
        wrapped_prompt = _build_agent_prompt(prompt_text, preview_dir, preview_url)

        cmd = [
            agy_bin,
            "--print",
            wrapped_prompt,
            "--output-format",
            "stream-json",
            "--dangerously-skip-permissions",
        ]
        if workspace.agy_conversation_id:
            cmd.extend(["--conversation", workspace.agy_conversation_id])
        chosen_model = (model_id or workspace.selected_model or settings.DEVELOP_AGY_MODEL).strip()
        if chosen_model:
            cmd.extend(["--model", chosen_model])

        push_step(
            {
                "id": "agy-start",
                "kind": "agent_step",
                "title": "اتصال به Antigravity",
                "detail": f"باینری: {agy_bin} | مدل: {chosen_model or 'پیش‌فرض'}",
                "state": "active",
            }
        )

        proc = subprocess.Popen(
            cmd,
            cwd=str(preview_dir),
            env=_build_agy_env(),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(active_pid=proc.pid)

        last_flush = time.monotonic()
        stderr_notes: list[str] = []
        result_text = ""
        result_status = ""
        timeout_seconds = max(60, int(settings.DEVELOP_AGY_TIMEOUT_SECONDS))

        assert proc.stdout is not None
        for raw_line in proc.stdout:
            workspace.refresh_from_db(fields=["cancel_requested"])
            if workspace.cancel_requested:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                raise InterruptedError("اجرای پرامپت توسط کاربر متوقف شد.")

            if time.monotonic() - start_ts > timeout_seconds:
                proc.kill()
                raise TimeoutError(f"اجرای Antigravity بیش از {timeout_seconds} ثانیه طول کشید.")

            line = raw_line.strip()
            if not line:
                continue

            if not line.startswith("{"):
                if "warning:" not in line.lower():
                    stderr_notes.append(line)
                continue

            try:
                event_obj = json.loads(line)
            except json.JSONDecodeError:
                stderr_notes.append(line)
                continue

            event_name = event_obj.get("event")
            if event_name == "init":
                conv_id = event_obj.get("conversation_id") or event_obj.get("init", {}).get("conversation_id")
                if conv_id and conv_id != workspace.agy_conversation_id:
                    workspace.agy_conversation_id = conv_id
                    DevelopWorkspace.objects.filter(id=workspace.id).update(agy_conversation_id=conv_id)
                push_step(
                    {
                        "id": "agy-start",
                        "kind": "agent_step",
                        "title": "اتصال به Antigravity برقرار شد",
                        "detail": f"شناسه گفتگو: {conv_id or '-'} (مسیر: {agy_cwd})",
                        "state": "done",
                    }
                )
            elif event_name == "step_update":
                step_data = event_obj.get("step_update", {})
                step_type = str(step_data.get("step_type", ""))
                step_state = str(step_data.get("state", "ACTIVE")).lower()
                step_index = step_data.get("step_index", 0)

                if step_type == "agent_response":
                    delta = str(step_data.get("text_delta", ""))
                    if delta:
                        content_parts.append(delta)
                        broadcast_develop_event(
                            "token_delta",
                            {
                                "message_id": assistant_msg.id,
                                "delta": delta,
                            },
                        )
                        if time.monotonic() - last_flush >= 0.4:
                            DevelopMessage.objects.filter(id=assistant_msg.id).update(
                                content="".join(content_parts),
                                updated_at=timezone.now(),
                            )
                            last_flush = time.monotonic()
                elif step_type and step_type != "user_input":
                    detail = (
                        step_data.get("text_delta")
                        or step_data.get("summary")
                        or step_data.get("command")
                        or step_data.get("path")
                        or ""
                    )
                    push_step(
                        {
                            "id": f"agy:{step_index}:{step_type}",
                            "kind": "tool" if "tool" in step_type or step_type in ("run_command", "code_action") else "agent_step",
                            "title": _format_step_title(step_type, step_data),
                            "detail": str(detail)[:400],
                            "state": "done" if step_state == "done" else "active",
                        }
                    )
            elif event_name == "result":
                res = event_obj.get("result", {})
                result_status = str(res.get("status", ""))
                result_text = str(res.get("response", ""))

        returncode = proc.wait()
        DevelopWorkspace.objects.filter(id=workspace.id).update(active_pid=None)

        final_text = "".join(content_parts).strip() or result_text.strip()
        if returncode != 0 and result_status != "SUCCESS":
            err_detail = "\n".join(stderr_notes[-10:]).strip() or f"کد خروج agy: {returncode}"
            raise RuntimeError(err_detail)

        DevelopWorkspace.objects.filter(id=workspace.id).update(status=DevelopWorkspace.Status.BUILDING_PREVIEW)
        broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.BUILDING_PREVIEW})

        build_logs: list[str] = []

        def on_build_log(msg: str) -> None:
            build_logs.append(msg)
            push_step(
                {
                    "id": "preview-build",
                    "kind": "preview",
                    "title": "ساخت و به‌روزرسانی پیش‌نمایش زنده",
                    "detail": "\n".join(build_logs[-6:]),
                    "state": "active",
                }
            )

        on_build_log("بررسی تغییرات و بیلد نسخه پیش‌نمایش...")
        preview_error = ""
        preview_healthy = False
        try:
            preview_info = rebuild_and_restart_preview(log_cb=on_build_log)
            preview_healthy = bool(preview_info.get("healthy"))
            push_step(
                {
                    "id": "preview-build",
                    "kind": "preview",
                    "title": "پیش‌نمایش زنده آماده است" if preview_healthy else "بیلد انجام شد (سرور پیش‌نمایش در حال بررسی)",
                    "detail": f"پیش‌نمایش ایزوله آماده تست روی {preview_url}",
                    "state": "done" if preview_healthy else "error",
                }
            )
        except Exception as exc:
            preview_error = str(exc)
            push_step(
                {
                    "id": "preview-build",
                    "kind": "error",
                    "title": "خطا در بیلد پیش‌نمایش",
                    "detail": preview_error[:1000],
                    "state": "error",
                }
            )

        changed_files = get_changed_files(preview_dir)
        duration = round(time.monotonic() - start_ts, 2)

        if not final_text:
            final_text = "تغییرات در محیط پیش‌نمایش اعمال شد."
        if preview_error:
            final_text += f"\n\n⚠️ خطا در بیلد پیش‌نمایش:\n{preview_error[:600]}"
        elif "پیش‌نمایش" not in final_text and preview_url not in final_text:
            final_text += f"\n\n🔗 برای تست زنده روی دکمه «مشاهده پیش‌نمایش زنده» کلیک کنید ({preview_url})."

        DevelopMessage.objects.filter(id=assistant_msg.id).update(
            content=final_text,
            status=DevelopMessage.Status.DONE,
            preview_url=preview_url,
            changed_files=changed_files,
            steps=steps,
            duration_seconds=duration,
            updated_at=timezone.now(),
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            active_pid=None,
            cancel_requested=False,
            preview_healthy=preview_healthy,
            last_preview_build_at=timezone.now(),
            last_error=preview_error,
        )
        broadcast_develop_event(
            "message_done",
            {
                "message_id": assistant_msg.id,
                "content": final_text,
                "preview_url": preview_url,
                "changed_files": changed_files,
                "steps": steps,
                "duration_seconds": duration,
                "preview_healthy": preview_healthy,
                "status": DevelopWorkspace.Status.IDLE,
            },
        )
    except InterruptedError as exc:
        duration = round(time.monotonic() - start_ts, 2)
        cancel_text = ("".join(content_parts).strip() + f"\n\n⏹️ {exc}").strip()
        push_step(
            {
                "id": "agy-cancelled",
                "kind": "error",
                "title": "متوقف شد",
                "detail": str(exc),
                "state": "error",
            }
        )
        DevelopMessage.objects.filter(id=assistant_msg.id).update(
            content=cancel_text,
            status=DevelopMessage.Status.CANCELLED,
            steps=steps,
            duration_seconds=duration,
            updated_at=timezone.now(),
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            active_pid=None,
            cancel_requested=False,
        )
        broadcast_develop_event(
            "message_done",
            {
                "message_id": assistant_msg.id,
                "content": cancel_text,
                "status": DevelopWorkspace.Status.IDLE,
                "message_status": DevelopMessage.Status.CANCELLED,
            },
        )
    except Exception as exc:
        logger.exception("Develop prompt execution failed")
        duration = round(time.monotonic() - start_ts, 2)
        err_text = str(exc)
        push_step(
            {
                "id": "agy-error",
                "kind": "error",
                "title": "خطا در اجرای پرامپت",
                "detail": err_text[:1000],
                "state": "error",
            }
        )
        final_err_content = ("".join(content_parts).strip() + f"\n\n❌ خطا: {err_text}").strip()
        DevelopMessage.objects.filter(id=assistant_msg.id).update(
            content=final_err_content,
            status=DevelopMessage.Status.FAILED,
            steps=steps,
            duration_seconds=duration,
            updated_at=timezone.now(),
        )
        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.IDLE,
            active_pid=None,
            cancel_requested=False,
            last_error=err_text,
        )
        broadcast_develop_event(
            "message_done",
            {
                "message_id": assistant_msg.id,
                "content": final_err_content,
                "status": DevelopWorkspace.Status.IDLE,
                "message_status": DevelopMessage.Status.FAILED,
                "error": err_text,
            },
        )
    finally:
        if _WORKSPACE_LOCK.locked():
            try:
                _WORKSPACE_LOCK.release()
            except RuntimeError:
                pass


def start_prompt_execution(
    workspace: DevelopWorkspace,
    user,
    prompt_text: str,
    new_session: bool = False,
    model_id: str = "",
) -> tuple[DevelopMessage, DevelopMessage]:
    """Acquire workspace lock and spawn background Antigravity CLI execution."""
    if not _WORKSPACE_LOCK.acquire(blocking=False):
        raise RuntimeError("در حال حاضر یک عملیات دیگر در حال اجراست. لطفاً تا پایان آن صبر کنید.")

    try:
        workspace.refresh_from_db()
        if workspace.status != DevelopWorkspace.Status.IDLE:
            raise RuntimeError("فضای پیش‌نمایش در حال پردازش عملیات دیگری است.")

        if new_session:
            workspace.agy_conversation_id = ""
        if model_id:
            workspace.selected_model = model_id.strip()
        workspace.status = DevelopWorkspace.Status.RUNNING_AGENT
        workspace.cancel_requested = False
        workspace.last_error = ""
        workspace.save(
            update_fields=[
                "agy_conversation_id",
                "selected_model",
                "status",
                "cancel_requested",
                "last_error",
                "updated_at",
            ]
        )

        user_msg = DevelopMessage.objects.create(
            workspace=workspace,
            author=user,
            role=DevelopMessage.Role.USER,
            content=prompt_text,
            status=DevelopMessage.Status.DONE,
        )
        assistant_msg = DevelopMessage.objects.create(
            workspace=workspace,
            role=DevelopMessage.Role.ASSISTANT,
            content="",
            status=DevelopMessage.Status.STREAMING,
        )

        broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.RUNNING_AGENT})
        thread = threading.Thread(
            target=_run_prompt_worker,
            args=(workspace.id, user_msg.id, assistant_msg.id, prompt_text, model_id),
            daemon=True,
        )
        thread.start()
        return user_msg, assistant_msg
    except Exception:
        DevelopWorkspace.objects.filter(id=workspace.id).update(status=DevelopWorkspace.Status.IDLE)
        if _WORKSPACE_LOCK.locked():
            try:
                _WORKSPACE_LOCK.release()
            except RuntimeError:
                pass
        raise


def request_cancel(workspace: DevelopWorkspace) -> None:
    DevelopWorkspace.objects.filter(id=workspace.id).update(cancel_requested=True)
    if workspace.active_pid:
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(workspace.active_pid), "/T", "/F"], capture_output=True, check=False)
            else:
                os.kill(workspace.active_pid, 15)
        except Exception:
            pass
