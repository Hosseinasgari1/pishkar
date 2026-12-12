from django.urls import path

from apps.develop.views import (
    DevelopCancelView,
    DevelopDeployView,
    DevelopDiffView,
    DevelopMessagesView,
    DevelopModelsView,
    DevelopNewSessionView,
    DevelopPreviewCheckView,
    DevelopPreviewEnterView,
    DevelopPreviewExitView,
    DevelopPreviewSessionView,
    DevelopPromptView,
    DevelopRebuildPreviewView,
    DevelopResetPreviewView,
    DevelopRollbackView,
    DevelopStatusView,
)

urlpatterns = [
    path("status/", DevelopStatusView.as_view(), name="develop-status"),
    path("models/", DevelopModelsView.as_view(), name="develop-models"),
    path("diff/", DevelopDiffView.as_view(), name="develop-diff"),
    path("messages/", DevelopMessagesView.as_view(), name="develop-messages"),
    path("prompt/", DevelopPromptView.as_view(), name="develop-prompt"),
    path("cancel/", DevelopCancelView.as_view(), name="develop-cancel"),
    path("new-session/", DevelopNewSessionView.as_view(), name="develop-new-session"),
    path("rebuild-preview/", DevelopRebuildPreviewView.as_view(), name="develop-rebuild-preview"),
    path("reset-preview/", DevelopResetPreviewView.as_view(), name="develop-reset-preview"),
    path("deploy/", DevelopDeployView.as_view(), name="develop-deploy"),
    path("rollback/", DevelopRollbackView.as_view(), name="develop-rollback"),
    path("preview-session/", DevelopPreviewSessionView.as_view(), name="develop-preview-session"),
    path("preview/", DevelopPreviewEnterView.as_view(), name="develop-preview-enter"),
    path("preview-exit/", DevelopPreviewExitView.as_view(), name="develop-preview-exit"),
    path("preview-check/", DevelopPreviewCheckView.as_view(), name="develop-preview-check"),
]
