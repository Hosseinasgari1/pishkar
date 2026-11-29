from django.contrib.auth.models import AbstractUser, UserManager as DjangoUserManager
from django.db import models

from apps.common.utils import normalize_iranian_phone, validate_iranian_phone


class UserManager(DjangoUserManager):
    """Custom user manager that requires and normalizes Iranian phone numbers."""

    def _create_user(self, username, email, password, **extra_fields):
        raw_phone = extra_fields.pop("phone", None)
        if not raw_phone:
            raise ValueError("شماره موبایل الزامی است.")
        extra_fields["phone"] = normalize_iranian_phone(raw_phone)
        return super()._create_user(username, email, password, **extra_fields)

    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_active", True)
        extra_fields.setdefault("is_phone_verified", True)
        return super().create_superuser(username, email, password, **extra_fields)


class User(AbstractUser):
    """Custom user model with unique normalized Iranian phone, verification status, and role."""

    class Role(models.TextChoices):
        EMPLOYER = "employer", "کارفرما"
        WORKER = "worker", "نیروی کار"

    phone = models.CharField(
        max_length=15,
        unique=True,
        validators=[validate_iranian_phone],
    )
    is_phone_verified = models.BooleanField(default=False)
    role = models.CharField(
        max_length=16,
        choices=Role.choices,
        null=True,
        blank=True,
        default=None,
    )

    REQUIRED_FIELDS = ["phone"]

    objects = UserManager()

    def save(self, *args, **kwargs):
        if self.phone:
            self.phone = normalize_iranian_phone(self.phone)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.username} ({self.phone})"


class PhoneOTP(models.Model):
    """Hashed one-time verification code tied to a normalized phone number and purpose."""

    class Purpose(models.TextChoices):
        REGISTER = "register", "ثبت‌نام"
        LOGIN = "login", "ورود"
        RESET = "reset", "بازیابی رمز عبور"

    phone = models.CharField(max_length=15, db_index=True)
    code_hash = models.CharField(max_length=128)
    purpose = models.CharField(
        max_length=16,
        choices=Purpose.choices,
        default=Purpose.REGISTER,
    )
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["phone", "purpose", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"OTP({self.phone}, {self.purpose}, consumed={self.consumed_at is not None})"
