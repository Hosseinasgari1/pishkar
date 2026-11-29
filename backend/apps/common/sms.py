from abc import ABC, abstractmethod
import logging

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.module_loading import import_string

logger = logging.getLogger("apps.common.sms")


class SmsBackend(ABC):
    """Abstract SMS backend so real SMS providers can be plugged in later."""

    @abstractmethod
    def send_otp(self, phone: str, code: str, purpose: str) -> None:
        """Send an OTP code to the target phone number."""


class ConsoleSmsBackend(SmsBackend):
    """Development SMS backend that logs OTP messages to the server console."""

    def send_otp(self, phone: str, code: str, purpose: str) -> None:
        logger.info("[SMS][console] phone=%s purpose=%s otp_code=%s", phone, purpose, code)


SMS_BACKENDS: dict[str, type[SmsBackend]] = {
    "console": ConsoleSmsBackend,
}


def get_sms_backend() -> SmsBackend:
    """Instantiate the configured SMS backend from `settings.SMS_BACKEND`."""
    configured = getattr(settings, "SMS_BACKEND", "console").strip()
    key = configured.lower()

    if key in SMS_BACKENDS:
        return SMS_BACKENDS[key]()

    if "." in configured:
        try:
            backend_cls = import_string(configured)
        except ImportError as exc:
            raise ImproperlyConfigured(f"Could not import SMS backend '{configured}'.") from exc
        if not issubclass(backend_cls, SmsBackend):
            raise ImproperlyConfigured(f"SMS backend '{configured}' must subclass SmsBackend.")
        return backend_cls()

    raise ImproperlyConfigured(f"Unknown SMS_BACKEND '{configured}'.")
