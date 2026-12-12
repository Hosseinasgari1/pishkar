import threading
from pathlib import Path

from django.conf import settings
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.develop.models import DevelopDeployment, DevelopMessage, DevelopWorkspace
from apps.develop.permissions import IsDevelopStaffUser
from apps.develop.serializers import (
    DevelopDeploymentSerializer,
    DevelopMessageSerializer,
    DevelopWorkspaceSerializer,
    PromptRequestSerializer,
    RollbackRequestSerializer,
)
from apps.develop.services.agy_runner import (
    find_agy_binary,
    request_cancel,
    start_prompt_execution,
)
from apps.develop.services.deploy_manager import (
    read_deploy_state,
    start_deploy,
    start_rollback,
)
from apps.develop.services.events import broadcast_develop_event
from apps.develop.services.git_ops import (
    ensure_preview_worktree,
    get_changed_files,
    get_commit_info,
    get_diff_summary,
    reset_preview_to_main,
)
from apps.develop.services.preview_manager import (
    check_preview_health,
    rebuild_and_restart_preview,
)


def _get_shared_workspace() -> DevelopWorkspace:
    workspace, _ = DevelopWorkspace.objects.get_or_create(slug="shared")
    return workspace


class DevelopStatusView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def get(self, request):
        workspace = _get_shared_workspace()
        repo_dir = Path(settings.DEVELOP_REPO_DIR)
        preview_dir = Path(settings.DEVELOP_PREVIEW_DIR)

        changed_files = []
        diff_stat = ""
        preview_commit = {"sha": "", "short_sha": "", "subject": "", "branch": ""}
        git_error = ""
        try:
            preview_dir = ensure_preview_worktree()
            changed_files = get_changed_files(preview_dir)
            diff_stat = get_diff_summary(preview_dir)["stat"]
            preview_commit = get_commit_info(preview_dir, "HEAD")
        except Exception as exc:
            git_error = str(exc)

        main_commit = get_commit_info(repo_dir, settings.DEVELOP_MAIN_BRANCH)
        preview_healthy = check_preview_health()
        if preview_healthy != workspace.preview_healthy:
            DevelopWorkspace.objects.filter(id=workspace.id).update(preview_healthy=preview_healthy)
            workspace.preview_healthy = preview_healthy

        agy_available = True
        agy_error = ""
        try:
            find_agy_binary()
        except FileNotFoundError as exc:
            agy_available = False
            agy_error = str(exc)

        deployments = DevelopDeployment.objects.filter(workspace=workspace)[:15]
        return Response(
            {
                "workspace": DevelopWorkspaceSerializer(workspace).data,
                "preview_url": settings.DEVELOP_PREVIEW_PUBLIC_PATH,
                "preview_healthy": preview_healthy,
                "main_commit": main_commit,
                "preview_commit": preview_commit,
                "changed_files": changed_files,
                "diff_stat": diff_stat,
                "git_error": git_error,
                "agy_available": agy_available,
                "agy_error": agy_error,
                "deployments": DevelopDeploymentSerializer(deployments, many=True).data,
                "deploy_state": read_deploy_state(),
            }
        )


class DevelopDiffView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def get(self, request):
        preview_dir = ensure_preview_worktree()
        return Response(
            {
                "changed_files": get_changed_files(preview_dir),
                **get_diff_summary(preview_dir),
            }
        )


class DevelopMessagesView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def get(self, request):
        workspace = _get_shared_workspace()
        messages = DevelopMessage.objects.filter(workspace=workspace).select_related("author")[:100]
        return Response(
            {
                "messages": DevelopMessageSerializer(messages, many=True).data,
            }
        )


class DevelopPromptView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        serializer = PromptRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        workspace = _get_shared_workspace()
        try:
            user_msg, assistant_msg = start_prompt_execution(
                workspace=workspace,
                user=request.user,
                prompt_text=serializer.validated_data["prompt"],
                new_session=serializer.validated_data["new_session"],
            )
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)

        return Response(
            {
                "user_message": DevelopMessageSerializer(user_msg).data,
                "assistant_message": DevelopMessageSerializer(assistant_msg).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )


class DevelopCancelView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        workspace = _get_shared_workspace()
        request_cancel(workspace)
        return Response({"detail": "درخواست توقف اجرا ارسال شد."})


class DevelopNewSessionView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        workspace = _get_shared_workspace()
        if workspace.status != DevelopWorkspace.Status.IDLE:
            return Response(
                {"detail": "امکان شروع گفتگوی جدید حین اجرای عملیات وجود ندارد."},
                status=status.HTTP_409_CONFLICT,
            )
        workspace.agy_conversation_id = ""
        workspace.save(update_fields=["agy_conversation_id", "updated_at"])
        sys_msg = DevelopMessage.objects.create(
            workspace=workspace,
            author=request.user,
            role=DevelopMessage.Role.SYSTEM,
            content="✨ گفتگوی جدید با Antigravity آغاز شد (فایل‌های پیش‌نمایش حفظ شده‌اند).",
            status=DevelopMessage.Status.DONE,
        )
        return Response(
            {
                "detail": "گفتگوی جدید آماده است.",
                "message": DevelopMessageSerializer(sys_msg).data,
            }
        )


class DevelopRebuildPreviewView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        workspace = _get_shared_workspace()
        if workspace.status != DevelopWorkspace.Status.IDLE:
            return Response(
                {"detail": "فضای توسعه در حال اجرای عملیات دیگری است."},
                status=status.HTTP_409_CONFLICT,
            )

        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.BUILDING_PREVIEW,
            last_error="",
        )
        broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.BUILDING_PREVIEW})

        def _worker():
            try:
                info = rebuild_and_restart_preview(force_frontend=True, force_backend=True)
                DevelopWorkspace.objects.filter(id=workspace.id).update(
                    status=DevelopWorkspace.Status.IDLE,
                    preview_healthy=bool(info.get("healthy")),
                    last_preview_build_at=timezone.now(),
                    last_error="",
                )
                broadcast_develop_event(
                    "preview_ready",
                    {
                        "status": DevelopWorkspace.Status.IDLE,
                        "preview_healthy": bool(info.get("healthy")),
                        "preview_url": settings.DEVELOP_PREVIEW_PUBLIC_PATH,
                    },
                )
            except Exception as exc:
                DevelopWorkspace.objects.filter(id=workspace.id).update(
                    status=DevelopWorkspace.Status.IDLE,
                    last_error=str(exc),
                )
                broadcast_develop_event(
                    "preview_ready",
                    {
                        "status": DevelopWorkspace.Status.IDLE,
                        "preview_healthy": False,
                        "error": str(exc),
                    },
                )

        threading.Thread(target=_worker, daemon=True).start()
        return Response({"detail": "بازسازی پیش‌نمایش آغاز شد."}, status=status.HTTP_202_ACCEPTED)


class DevelopResetPreviewView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        workspace = _get_shared_workspace()
        if workspace.status != DevelopWorkspace.Status.IDLE:
            return Response(
                {"detail": "فضای توسعه در حال اجرای عملیات دیگری است."},
                status=status.HTTP_409_CONFLICT,
            )

        DevelopWorkspace.objects.filter(id=workspace.id).update(
            status=DevelopWorkspace.Status.BUILDING_PREVIEW,
            last_error="",
        )
        broadcast_develop_event("workspace_status", {"status": DevelopWorkspace.Status.BUILDING_PREVIEW})

        def _worker():
            try:
                preview_dir = ensure_preview_worktree()
                reset_preview_to_main(preview_dir)
                info = rebuild_and_restart_preview(force_frontend=True, force_backend=True)
                sys_msg = DevelopMessage.objects.create(
                    workspace=workspace,
                    author=request.user,
                    role=DevelopMessage.Role.SYSTEM,
                    content="🧹 تغییرات منتشرنشده پیش‌نمایش بازنشانی شد و محیط پیش‌نمایش با نسخه اصلی همگام گردید.",
                    status=DevelopMessage.Status.DONE,
                )
                DevelopWorkspace.objects.filter(id=workspace.id).update(
                    status=DevelopWorkspace.Status.IDLE,
                    preview_healthy=bool(info.get("healthy")),
                    last_preview_build_at=timezone.now(),
                )
                broadcast_develop_event(
                    "preview_ready",
                    {
                        "status": DevelopWorkspace.Status.IDLE,
                        "preview_healthy": bool(info.get("healthy")),
                        "message": DevelopMessageSerializer(sys_msg).data,
                    },
                )
            except Exception as exc:
                DevelopWorkspace.objects.filter(id=workspace.id).update(
                    status=DevelopWorkspace.Status.IDLE,
                    last_error=str(exc),
                )
                broadcast_develop_event(
                    "preview_ready",
                    {
                        "status": DevelopWorkspace.Status.IDLE,
                        "preview_healthy": False,
                        "error": str(exc),
                    },
                )

        threading.Thread(target=_worker, daemon=True).start()
        return Response({"detail": "بازنشانی پیش‌نمایش آغاز شد."}, status=status.HTTP_202_ACCEPTED)


class DevelopDeployView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        workspace = _get_shared_workspace()
        try:
            deployment = start_deploy(workspace, request.user)
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"deployment": DevelopDeploymentSerializer(deployment).data},
            status=status.HTTP_202_ACCEPTED,
        )


class DevelopRollbackView(APIView):
    permission_classes = [IsDevelopStaffUser]

    def post(self, request):
        serializer = RollbackRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        workspace = _get_shared_workspace()

        target_commit = serializer.validated_data.get("commit", "").strip()
        deployment_id = serializer.validated_data.get("deployment_id")
        if deployment_id and not target_commit:
            dep = DevelopDeployment.objects.filter(id=deployment_id, workspace=workspace).first()
            if not dep:
                return Response({"detail": "رکورد انتشار یافت نشد."}, status=status.HTTP_404_NOT_FOUND)
            target_commit = dep.previous_commit or dep.target_commit

        if not target_commit:
            return Response({"detail": "شناسه commit معتبری برای بازگشت یافت نشد."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            deployment = start_rollback(workspace, request.user, target_commit)
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {"deployment": DevelopDeploymentSerializer(deployment).data},
            status=status.HTTP_202_ACCEPTED,
        )
