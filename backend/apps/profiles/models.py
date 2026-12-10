from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.common.utils import (
    normalize_iranian_legal_id,
    normalize_iranian_national_code,
    validate_iranian_legal_id,
    validate_iranian_national_code,
)


class SkillCategory(models.Model):
    """Hierarchical skill category tree for workers."""

    name = models.CharField(max_length=100)
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="children",
    )
    supports_remote = models.BooleanField(default=False)
    supports_worker_location = models.BooleanField(default=False)

    class Meta:
        verbose_name = "Skill category"
        verbose_name_plural = "Skill categories"
        ordering = ["id"]

    def __str__(self) -> str:
        if self.parent_id:
            return f"{self.parent.name} / {self.name}"
        return self.name


class Profile(models.Model):
    """Common profile shared by all users regardless of role."""

    class PersonType(models.TextChoices):
        NATURAL = "natural", "شخص حقیقی"
        LEGAL = "legal", "شخص حقوقی"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    person_type = models.CharField(
        max_length=16,
        choices=PersonType.choices,
        default=PersonType.NATURAL,
    )
    full_name = models.CharField(max_length=150, blank=True, default="")
    national_code = models.CharField(
        max_length=10,
        null=True,
        blank=True,
        default=None,
        validators=[validate_iranian_national_code],
    )
    legal_national_id = models.CharField(
        max_length=11,
        unique=True,
        null=True,
        blank=True,
        default=None,
        validators=[validate_iranian_legal_id],
    )
    city = models.CharField(max_length=100, blank=True, default="")
    headline = models.CharField(max_length=120, blank=True, default="")
    avatar = models.ImageField(upload_to="avatars/", null=True, blank=True)
    cover_image = models.ImageField(upload_to="covers/", null=True, blank=True)
    bio = models.TextField(blank=True, default="")
    is_completed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        if self.national_code is not None:
            stripped = str(self.national_code).strip()
            self.national_code = (
                normalize_iranian_national_code(stripped) if stripped else None
            )
        if self.legal_national_id is not None:
            stripped_legal = str(self.legal_national_id).strip()
            self.legal_national_id = (
                normalize_iranian_legal_id(stripped_legal) if stripped_legal else None
            )
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"Profile({self.user.username})"


class WorkerProfile(models.Model):
    """Role-specific profile for service workers."""

    class WorkMode(models.TextChoices):
        ONSITE = "onsite", "حضوری"
        REMOTE = "remote", "دورکاری"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="worker_profile",
    )
    skills = models.ManyToManyField(SkillCategory, blank=True, related_name="workers")
    work_modes = models.JSONField(default=list, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)

    def __str__(self) -> str:
        return f"WorkerProfile({self.user.username})"


class WorkerSkillSetting(models.Model):
    """Per-skill work mode and optional worker-location coordinates for a worker."""

    class SkillWorkMode(models.TextChoices):
        EMPLOYER_LOCATION = "employer_location", "در موقعیت کارفرما"
        WORKER_LOCATION = "worker_location", "در موقعیت خودم"
        REMOTE = "remote", "دورکاری"

    worker_profile = models.ForeignKey(
        WorkerProfile,
        on_delete=models.CASCADE,
        related_name="skill_settings",
    )
    skill = models.ForeignKey(
        SkillCategory,
        on_delete=models.CASCADE,
        related_name="worker_settings",
    )
    work_modes = models.JSONField(default=list, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["worker_profile", "skill"],
                name="unique_skill_setting_per_worker",
            )
        ]

    def __str__(self) -> str:
        return f"WorkerSkillSetting({self.worker_profile.user.username}, {self.skill.name})"


class EmployerProfile(models.Model):
    """Role-specific profile for employers."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="employer_profile",
    )
    company_name = models.CharField(max_length=150, blank=True, default="")

    def __str__(self) -> str:
        return f"EmployerProfile({self.user.username})"


class PortfolioItem(models.Model):
    """Unified work case (portfolio / work record) or store product on a user's showcase."""

    class Kind(models.TextChoices):
        PORTFOLIO = "portfolio", "نمونه کار"
        PRODUCT = "product", "محصول فروشگاهی"

    class WorkLocationMode(models.TextChoices):
        REMOTE = "remote", "دورکاری"
        MAP = "map", "انتخاب از روی نقشه"

    class EmployerConfirmationStatus(models.TextChoices):
        NONE = "none", "بدون درخواست"
        PENDING = "pending", "در انتظار تایید کارفرما"
        VERIFIED = "verified", "تایید شده توسط کارفرما"
        REJECTED = "rejected", "رد شده توسط کارفرما"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="portfolio_items",
    )
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        default=Kind.PORTFOLIO,
    )
    title = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")
    image = models.ImageField(upload_to="portfolio/", blank=True, null=True)
    video = models.FileField(upload_to="portfolio/videos/", blank=True, null=True)
    price = models.PositiveBigIntegerField(null=True, blank=True)
    skill = models.ForeignKey(
        SkillCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="portfolio_items",
    )
    progress_percent = models.PositiveSmallIntegerField(
        default=100,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    work_location_mode = models.CharField(
        max_length=16,
        choices=WorkLocationMode.choices,
        blank=True,
        default="",
    )
    lat = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    lng = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    employer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="employer_work_cases",
    )
    employer_confirmation_status = models.CharField(
        max_length=16,
        choices=EmployerConfirmationStatus.choices,
        default=EmployerConfirmationStatus.NONE,
    )
    employer_responded_at = models.DateTimeField(null=True, blank=True)
    is_pishkar_project = models.BooleanField(default=False)
    views_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"PortfolioItem({self.user.username}, {self.kind}, {self.title})"


class WorkerCredential(models.Model):
    """Work history entry or skill verification credential shown on a worker's profile."""

    class Kind(models.TextChoices):
        EXPERIENCE = "experience", "سابقه کار"
        CERTIFICATE = "certificate", "مدرک و گواهینامه"

    class CredentialType(models.TextChoices):
        UNIVERSITY_DEGREE = "university_degree", "مدرک دانشگاهی (دیپلم به بالا)"
        BUSINESS_LICENSE = "business_license", "پروانه کسب"
        TECHNICAL_CERT = "technical_cert", "گواهی فنی حرفه‌ای"
        PEER_ENDORSEMENT = "peer_endorsement", "تایید توسط دیگران"

    class VerificationStatus(models.TextChoices):
        PENDING = "pending", "در انتظار تایید"
        VERIFIED = "verified", "تایید شده"
        REJECTED = "rejected", "رد شده"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="credentials",
    )
    skill = models.ForeignKey(
        SkillCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="credentials",
    )
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        default=Kind.EXPERIENCE,
    )
    credential_type = models.CharField(
        max_length=24,
        choices=CredentialType.choices,
        blank=True,
        default="",
    )
    tracking_code = models.CharField(max_length=120, blank=True, default="")
    endorser = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="endorsement_requests_received",
    )
    verification_status = models.CharField(
        max_length=16,
        choices=VerificationStatus.choices,
        default=VerificationStatus.VERIFIED,
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    title = models.CharField(max_length=150)
    organization = models.CharField(max_length=150, blank=True, default="")
    period = models.CharField(max_length=80, blank=True, default="")
    description = models.TextField(blank=True, default="")
    document_image = models.ImageField(upload_to="credentials/", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"WorkerCredential({self.user.username}, {self.kind}, {self.title})"


class UserFollow(models.Model):
    """Follower -> following relation for home feed stories, posts, and explorer discovery."""

    follower = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="following_relations",
    )
    following = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="follower_relations",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["follower", "following"],
                name="unique_user_follow",
            ),
            models.CheckConstraint(
                condition=~models.Q(follower=models.F("following")),
                name="prevent_self_follow",
            ),
        ]

    def __str__(self) -> str:
        return f"UserFollow({self.follower_id} -> {self.following_id})"


class ColleagueConnection(models.Model):
    """Mutual specialized colleague connection for work offers and team collaboration."""

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار تایید"
        ACCEPTED = "accepted", "همکار"
        REJECTED = "rejected", "رد شده"

    requester = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="colleague_requests_sent",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="colleague_requests_received",
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["requester", "recipient"],
                name="unique_colleague_pair",
            ),
            models.CheckConstraint(
                condition=~models.Q(requester=models.F("recipient")),
                name="prevent_self_colleague",
            ),
        ]

    def __str__(self) -> str:
        return f"ColleagueConnection({self.requester_id} <-> {self.recipient_id}, {self.status})"


class ColleagueCollaborationOffer(models.Model):
    """Job referral or team collaboration offer exchanged between mutual colleagues."""

    class OfferType(models.TextChoices):
        TEAM_COLLABORATION = "team_collaboration", "پیشنهاد همکاری در یک کار"
        JOB_REFERRAL = "job_referral", "پیشنهاد کاری مرتبط"

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار پاسخ"
        ACCEPTED = "accepted", "پذیرفته شده"
        REJECTED = "rejected", "رد شده"

    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sent_colleague_offers",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="received_colleague_offers",
    )
    offer_type = models.CharField(
        max_length=24,
        choices=OfferType.choices,
        default=OfferType.TEAM_COLLABORATION,
    )
    job_request = models.ForeignKey(
        "jobs.JobRequest",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="colleague_offers",
    )
    title = models.CharField(max_length=160)
    message = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(sender=models.F("recipient")),
                name="prevent_self_colleague_offer",
            ),
        ]

    def __str__(self) -> str:
        return f"ColleagueOffer({self.sender_id} -> {self.recipient_id}, {self.offer_type}, {self.status})"
