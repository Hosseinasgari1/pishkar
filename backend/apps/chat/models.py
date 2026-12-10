import uuid

from django.conf import settings
from django.db import models

from apps.jobs.storage import get_media_storage


def chat_attachment_upload_to(instance, filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    kind = instance.kind or "file"
    return f"chat/attachments/{kind}/{uuid.uuid4().hex}.{ext}"


class Workshop(models.Model):
    """Groups multiple WorkRooms when an employer selects more than one worker."""

    request = models.OneToOneField(
        "jobs.JobRequest",
        on_delete=models.CASCADE,
        related_name="workshop",
    )
    employer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="workshops",
    )
    title = models.CharField(max_length=160)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"Workshop #{self.id} (req={self.request_id})"


class WorkRoom(models.Model):
    """One-to-one workroom between an employer and a selected worker for a JobRequest."""

    class Status(models.TextChoices):
        ACTIVE = "active", "فعال"
        COMPLETED = "completed", "تکمیل‌شده"
        CANCELLED = "cancelled", "لغو شده"

    request = models.ForeignKey(
        "jobs.JobRequest",
        on_delete=models.CASCADE,
        related_name="work_rooms",
    )
    workshop = models.ForeignKey(
        Workshop,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="rooms",
    )
    employer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="employer_rooms",
    )
    worker = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="worker_rooms",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    last_message_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    # Reserved / Phase 4 escrow & workflow tracking
    deposit_requested_amount = models.PositiveBigIntegerField(null=True, blank=True)
    agreed_amount = models.PositiveBigIntegerField(null=True, blank=True)
    worker_arrived_at = models.DateTimeField(null=True, blank=True)
    arrival_confirmed_at = models.DateTimeField(null=True, blank=True)
    worker_marked_done_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-last_message_at", "-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["request", "worker"],
                name="unique_workroom_per_request_worker",
            )
        ]

    def __str__(self) -> str:
        return f"WorkRoom #{self.id} (req={self.request_id}, worker={self.worker_id})"


class RoomMember(models.Model):
    """Per-user read pointer within a WorkRoom for unread counting."""

    room = models.ForeignKey(
        WorkRoom,
        on_delete=models.CASCADE,
        related_name="members",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="room_memberships",
    )
    last_read_message_id = models.BigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["room", "user"],
                name="unique_room_member",
            )
        ]

    def __str__(self) -> str:
        return f"RoomMember(room={self.room_id}, user={self.user_id}, read={self.last_read_message_id})"


class Message(models.Model):
    """Chat message (text, image, file, or system event) inside a WorkRoom."""

    class Kind(models.TextChoices):
        TEXT = "text", "متن"
        IMAGE = "image", "تصویر"
        FILE = "file", "فایل"
        SYSTEM = "system", "سیستمی"

    room = models.ForeignKey(
        WorkRoom,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="chat_messages",
    )
    kind = models.CharField(
        max_length=12,
        choices=Kind.choices,
        default=Kind.TEXT,
    )
    body = models.TextField(blank=True, default="")
    attachment = models.FileField(
        upload_to=chat_attachment_upload_to,
        storage=get_media_storage,
        null=True,
        blank=True,
    )
    attachment_name = models.CharField(max_length=255, blank=True, default="")
    attachment_size = models.PositiveBigIntegerField(null=True, blank=True)
    attachment_mime = models.CharField(max_length=120, blank=True, default="")
    meta = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["room", "id"]),
        ]

    def __str__(self) -> str:
        return f"Message #{self.id} (room={self.room_id}, {self.kind})"


class SocialChannel(models.Model):
    """Social messenger channel: 1:1 colleague direct chat, colleague group, or virtual company."""

    class ChannelType(models.TextChoices):
        DIRECT = "direct", "گفتگوی دونفره"
        GROUP = "group", "گروه"
        COMPANY = "company", "شرکت مجازی"

    channel_type = models.CharField(
        max_length=16,
        choices=ChannelType.choices,
        default=ChannelType.DIRECT,
    )
    title = models.CharField(max_length=160, blank=True, default="")
    description = models.TextField(blank=True, default="")
    creator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="created_social_channels",
    )
    skill_category = models.ForeignKey(
        "profiles.SkillCategory",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="virtual_companies",
    )
    last_message_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-last_message_at", "-created_at", "-id"]

    def __str__(self) -> str:
        return f"SocialChannel #{self.id} ({self.channel_type}: {self.title or self.id})"


class SocialChannelMember(models.Model):
    """Membership & invitation state within a SocialChannel."""

    class Role(models.TextChoices):
        OWNER = "owner", "مدیر"
        MEMBER = "member", "عضو"

    class Status(models.TextChoices):
        ACTIVE = "active", "عضو"
        INVITED = "invited", "در انتظار تایید"
        DECLINED = "declined", "رد شده"

    channel = models.ForeignKey(
        SocialChannel,
        on_delete=models.CASCADE,
        related_name="members",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="social_memberships",
    )
    role = models.CharField(
        max_length=16,
        choices=Role.choices,
        default=Role.MEMBER,
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sent_channel_invitations",
    )
    last_read_message_id = models.BigIntegerField(default=0)
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["channel", "user"],
                name="unique_social_channel_member",
            )
        ]

    def __str__(self) -> str:
        return f"SocialMember(ch={self.channel_id}, u={self.user_id}, {self.status})"


class SocialMessage(models.Model):
    """Chat message inside a SocialChannel."""

    class Kind(models.TextChoices):
        TEXT = "text", "متن"
        SYSTEM = "system", "سیستمی"

    channel = models.ForeignKey(
        SocialChannel,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="social_messages",
    )
    kind = models.CharField(
        max_length=12,
        choices=Kind.choices,
        default=Kind.TEXT,
    )
    body = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["channel", "id"]),
        ]

    def __str__(self) -> str:
        return f"SocialMessage #{self.id} (ch={self.channel_id})"
