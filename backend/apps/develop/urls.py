from django.urls import path

from apps.develop.views import (
    DevelopCancelView,
    DevelopDeployView,
    DevelopDiffView,
    DevelopMessagesView,
    DevelopNewSessionView,
    DevelopPromptView,
    DevelopRebuildPreviewView,
    DevelopResetPreviewView,
    DevelopRollbackView,
    DevelopStatusView,
)

urlpatterns = [
    path("status/", DevelopStatusView.as_view(), name="develop-status"),
    path("diff/", DevelopDiffView.as_view(), name="develop-diff"),
    path("messages/", DevelopMessagesView.as_view(), name="develop-messages"),
    path("prompt/", DevelopPromptView.as_view(), name="develop-prompt"),
    path("cancel/", DevelopCancelView.as_view(), name="develop-cancel"),
    path("new-session/", DevelopNewSessionView.as_view(), name="develop-new-session"),
    path("rebuild-preview/", DevelopRebuildPreviewView.as_view(), name="develop-rebuild-preview"),
    path("reset-preview/", DevelopResetPreviewView.as_view(), name="develop-reset-preview"),
    path("deploy/", DevelopDeployView.as_view(), name="develop-deploy"),
    path("rollback/", DevelopRollbackView.as_view(), name="develop-rollback"),
]
