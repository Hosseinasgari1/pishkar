from django.conf import settings
from django.db import models


class DevelopWorkspace(models.Model):
    """Tracks the shared AI development workspace, Antigravity conversation, and preview state."""

    class Status(models.TextChoices):
        IDLE = "idle", "آماده"
        RUNNING_AGENT = "running_agent", "در حال اجرای پرامپت"
        BUILDING_PREVIEW = "building_preview", "در حال بیلد پیش‌نمایش"
        DEPLOYING = "deploying", "در حال انتشار"
        ROLLING_BACK = "rolling_back", "در حال بازگشت نسخه"
        ERROR = "error", "خطا"

    slug = models.SlugField(max_length=32, unique=True, default="shared")
    agy_conversation_id = models.CharField(max_length=128, blank=True, default="")
    selected_model = models.CharField(max_length=128, blank=True, default="")
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.IDLE,
    )
    active_pid = models.IntegerField(null=True, blank=True)
    cancel_requested = models.BooleanField(default=False)
    preview_healthy = models.BooleanField(default=False)
    last_preview_build_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "فضای توسعه"
        verbose_name_plural = "فضاهای توسعه"

    def __str__(self) -> str:
        return f"DevelopWorkspace({self.slug}, {self.status})"


class DevelopMessage(models.Model):
    """Stores chat messages, agent reasoning/tool steps, and preview links in /develop."""

    class Role(models.TextChoices):
        USER = "user", "کاربر"
        ASSISTANT = "assistant", "دستیار Antigravity"
        SYSTEM = "system", "سیستم"

    class Status(models.TextChoices):
        PENDING = "pending", "در صف"
        STREAMING = "streaming", "در حال اجرا"
        DONE = "done", "تکمیل‌شده"
        CANCELLED = "cancelled", "لغوشده"
        FAILED = "failed", "ناموفق"

    workspace = models.ForeignKey(
        DevelopWorkspace,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="develop_messages",
    )
    role = models.CharField(max_length=16, choices=Role.choices)
    content = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.DONE,
    )
    preview_url = models.CharField(max_length=255, blank=True, default="")
    changed_files = models.JSONField(default=list, blank=True)
    steps = models.JSONField(default=list, blank=True)
    duration_seconds = models.FloatField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]
        verbose_name = "پیام توسعه"
        verbose_name_plural = "پیام‌های توسعه"

    def __str__(self) -> str:
        return f"DevelopMessage({self.id}, {self.role}, {self.status})"


class DevelopDeployment(models.Model):
    """Audit log of production deployments and rollbacks triggered from /develop."""

    class Action(models.TextChoices):
        DEPLOY = "deploy", "انتشار"
        ROLLBACK = "rollback", "بازگشت نسخه"

    class Status(models.TextChoices):
        RUNNING = "running", "در حال اجرا"
        RESTARTING = "restarting", "در حال راه‌اندازی مجدد"
        SUCCEEDED = "succeeded", "موفق"
        FAILED = "failed", "ناموفق"

    workspace = models.ForeignKey(
        DevelopWorkspace,
        on_delete=models.CASCADE,
        related_name="deployments",
    )
    triggered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="develop_deployments",
    )
    action = models.CharField(
        max_length=16,
        choices=Action.choices,
        default=Action.DEPLOY,
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.RUNNING,
    )
    previous_commit = models.CharField(max_length=64, blank=True, default="")
    target_commit = models.CharField(max_length=64, blank=True, default="")
    summary = models.TextField(blank=True, default="")
    log = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        verbose_name = "تاریخچه انتشار"
        verbose_name_plural = "تاریخچه انتشارها"

    def __str__(self) -> str:
        return f"DevelopDeployment({self.id}, {self.action}, {self.status})"
