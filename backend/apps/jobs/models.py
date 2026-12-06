import uuid

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.jobs.storage import get_media_storage
from apps.profiles.models import SkillCategory


def job_media_upload_to(instance, filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    kind = instance.kind or "other"
    return f"jobs/media/{kind}/{uuid.uuid4().hex}.{ext}"


class JobCategoryConfig(models.Model):
    """Marks which SkillCategory items are enabled as job request categories."""

    category = models.OneToOneField(
        SkillCategory,
        on_delete=models.CASCADE,
        related_name="job_config",
    )
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self) -> str:
        return f"JobCategory({self.category.name}, active={self.is_active})"


class CategoryMetric(models.Model):
    """Descriptive dynamic metric definitions attached to a job category."""

    class FieldType(models.TextChoices):
        TEXT = "text", "متنی"
        SELECT = "select", "انتخابی"
        NUMBER = "number", "عددی"

    category = models.ForeignKey(
        SkillCategory,
        on_delete=models.CASCADE,
        related_name="metrics",
    )
    key = models.CharField(max_length=64)
    label = models.CharField(max_length=120)
    field_type = models.CharField(
        max_length=16,
        choices=FieldType.choices,
        default=FieldType.TEXT,
    )
    options = models.JSONField(default=list, blank=True)
    placeholder = models.CharField(max_length=160, blank=True, default="")
    is_required = models.BooleanField(default=False)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "key"],
                name="unique_metric_key_per_category",
            )
        ]

    def __str__(self) -> str:
        return f"{self.category.name}: {self.label} ({self.key})"


class JobRequest(models.Model):
    """Employer job request matched to eligible workers."""

    class WorkMode(models.TextChoices):
        EMPLOYER_GOES = "employer_goes", "کارفرما می‌رود"
        WORKER_COMES = "worker_comes", "نیروی کار می‌آید"
        BOTH = "both", "فرقی ندارد (هر دو حالت حضوری)"
        REMOTE = "remote", "دورکاری"

    class Status(models.TextChoices):
        DRAFT = "draft", "پیش‌نویس"
        SEARCHING = "searching", "در حال جستجو"
        MATCHED = "matched", "انتخاب انجام شد"
        CANCELLED = "cancelled", "لغو شده"

    employer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="job_requests",
    )
    target_worker = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="targeted_job_requests",
    )
    description = models.TextField()
    category = models.ForeignKey(
        SkillCategory,
        on_delete=models.PROTECT,
        related_name="job_requests",
    )
    metrics = models.JSONField(default=dict, blank=True)
    start_at = models.DateTimeField(null=True, blank=True)
    workers_needed = models.PositiveSmallIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
    )
    is_urgent = models.BooleanField(default=False)
    work_mode = models.CharField(
        max_length=20,
        choices=WorkMode.choices,
    )
    work_modes = models.JSONField(default=list, blank=True)
    lat = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    lng = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    address = models.TextField(null=True, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
    )
    current_round = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["employer", "status", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"JobRequest #{self.id} ({self.category.name}, {self.status})"


class JobMedia(models.Model):
    """Media attachment belonging to a JobRequest."""

    class Kind(models.TextChoices):
        IMAGE = "image", "تصویر"
        VIDEO = "video", "ویدیو"
        AUDIO = "audio", "صوت"

    request = models.ForeignKey(
        JobRequest,
        on_delete=models.CASCADE,
        related_name="media",
    )
    file = models.FileField(
        upload_to=job_media_upload_to,
        storage=get_media_storage,
    )
    kind = models.CharField(max_length=10, choices=Kind.choices)
    size = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"JobMedia #{self.id} ({self.kind}, request={self.request_id})"


class JobInvite(models.Model):
    """Invitation sent to a candidate worker for a JobRequest."""

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار پاسخ"
        ACCEPTED = "accepted", "پذیرفته‌شده"
        REJECTED = "rejected", "ردشده"
        EXPIRED = "expired", "منقضی‌شده"
        SELECTED = "selected", "انتخاب‌شده"
        NOT_SELECTED = "not_selected", "انتخاب‌نشده"

    request = models.ForeignKey(
        JobRequest,
        on_delete=models.CASCADE,
        related_name="invites",
    )
    worker = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="job_invites",
    )
    round = models.PositiveIntegerField(default=1)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["request", "worker"],
                name="unique_invite_per_request_worker",
            )
        ]
        indexes = [
            models.Index(fields=["worker", "status", "-created_at"]),
            models.Index(fields=["request", "status", "round"]),
        ]

    def __str__(self) -> str:
        return f"JobInvite #{self.id} (req={self.request_id}, worker={self.worker_id}, {self.status})"
