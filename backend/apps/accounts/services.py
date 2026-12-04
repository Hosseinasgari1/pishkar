from dataclasses import dataclass
from datetime import timedelta
import math
import secrets

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core import signing
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import PhoneOTP
from apps.common.sms import get_sms_backend


class OTPError(Exception):
    """Base exception for OTP verification and dispatch errors."""


class OTPCooldownError(OTPError):
    """Raised when requesting a new OTP before the resend cooldown has elapsed."""

    def __init__(self, retry_after: int):
        self.retry_after = retry_after
        super().__init__(f"لطفاً {retry_after} ثانیه تا ارسال مجدد صبر کنید.")


class OTPInvalidError(OTPError):
    """Raised when no matching valid OTP code is found."""


class OTPExpiredError(OTPError):
    """Raised when the active OTP code has expired."""


class OTPMaxAttemptsError(OTPError):
    """Raised when the OTP wrong-attempt limit has been reached."""


@dataclass(frozen=True)
class OTPDispatchResult:
    otp: PhoneOTP
    code: str
    expires_in: int
    resend_after: int


_REGISTRATION_SIGNER = signing.TimestampSigner(salt="pishkar-register-v1")


def create_registration_token(phone: str) -> str:
    """Create a short-lived signed token proving OTP ownership of `phone`."""
    return _REGISTRATION_SIGNER.sign(phone)


def verify_registration_token(token: str) -> str:
    """Validate signed registration token and return the verified normalized phone."""
    max_age = int(getattr(settings, "REGISTRATION_TOKEN_TTL_SECONDS", 900))
    try:
        return _REGISTRATION_SIGNER.unsign(token, max_age=max_age)
    except signing.SignatureExpired as exc:
        raise OTPExpiredError("مهلت تکمیل ثبت‌نام به پایان رسیده است. لطفاً دوباره شماره خود را تایید کنید.") from exc
    except signing.BadSignature as exc:
        raise OTPInvalidError("توکن ثبت‌نام نامعتبر است.") from exc


def generate_otp_code(length: int = 6) -> str:
    """Generate a cryptographically random numeric OTP code."""
    upper = 10**length
    return f"{secrets.randbelow(upper):0{length}d}"


def hash_otp_code(code: str) -> str:
    return make_password(code)


def verify_otp_hash(code: str, code_hash: str) -> bool:
    return check_password(code, code_hash)


def should_expose_dev_code() -> bool:
    """Expose dev_code when console SMS backend is active in debug or test-OTP mode."""
    if getattr(settings, "SMS_BACKEND", "").strip().lower() != "console":
        return False
    return bool(
        getattr(settings, "DEBUG", False)
        or getattr(settings, "EXPOSE_TEST_OTP", False)
    )


def issue_otp(
    phone: str,
    purpose: str = PhoneOTP.Purpose.REGISTER,
    *,
    enforce_cooldown: bool = True,
) -> OTPDispatchResult:
    """Create and send a new OTP code for the given normalized phone and purpose."""
    now = timezone.now()
    cooldown_seconds = int(getattr(settings, "OTP_RESEND_COOLDOWN_SECONDS", 60))
    ttl_seconds = int(getattr(settings, "OTP_TTL_SECONDS", 120))

    if enforce_cooldown:
        latest = (
            PhoneOTP.objects.filter(phone=phone, purpose=purpose)
            .order_by("-created_at")
            .first()
        )
        if latest is not None:
            elapsed = (now - latest.created_at).total_seconds()
            if elapsed < cooldown_seconds:
                retry_after = max(1, math.ceil(cooldown_seconds - elapsed))
                raise OTPCooldownError(retry_after=retry_after)

    code = generate_otp_code(6)
    code_hash = hash_otp_code(code)
    expires_at = now + timedelta(seconds=ttl_seconds)

    with transaction.atomic():
        PhoneOTP.objects.filter(
            phone=phone,
            purpose=purpose,
            consumed_at__isnull=True,
        ).update(consumed_at=now)

        otp = PhoneOTP.objects.create(
            phone=phone,
            code_hash=code_hash,
            purpose=purpose,
            expires_at=expires_at,
        )

    get_sms_backend().send_otp(phone=phone, code=code, purpose=purpose)

    return OTPDispatchResult(
        otp=otp,
        code=code,
        expires_in=ttl_seconds,
        resend_after=cooldown_seconds,
    )


def verify_otp(
    phone: str,
    code: str,
    purpose: str = PhoneOTP.Purpose.REGISTER,
) -> PhoneOTP:
    """Verify the latest unconsumed OTP code, enforcing TTL and max wrong attempts."""
    now = timezone.now()
    max_attempts = int(getattr(settings, "OTP_MAX_ATTEMPTS", 5))
    error_to_raise: OTPError | None = None
    verified_otp: PhoneOTP | None = None

    with transaction.atomic():
        otp = (
            PhoneOTP.objects.select_for_update()
            .filter(phone=phone, purpose=purpose, consumed_at__isnull=True)
            .order_by("-created_at")
            .first()
        )

        if otp is None:
            error_to_raise = OTPInvalidError("کد تایید نامعتبر یا منقضی است.")
        elif otp.attempts >= max_attempts:
            error_to_raise = OTPMaxAttemptsError(
                "حداکثر تعداد تلاش برای این کد به پایان رسیده است. لطفاً کد جدید درخواست کنید."
            )
        elif now > otp.expires_at:
            error_to_raise = OTPExpiredError("کد تایید نامعتبر یا منقضی است.")
        elif not verify_otp_hash(code, otp.code_hash):
            otp.attempts += 1
            otp.save(update_fields=["attempts"])
            error_to_raise = OTPInvalidError("کد تایید نامعتبر یا منقضی است.")
        else:
            otp.consumed_at = now
            otp.save(update_fields=["consumed_at"])
            verified_otp = otp

    if error_to_raise is not None:
        raise error_to_raise

    assert verified_otp is not None
    return verified_otp
