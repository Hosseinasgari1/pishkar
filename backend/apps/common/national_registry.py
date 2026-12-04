from abc import ABC, abstractmethod
from dataclasses import dataclass
import json
import logging
from urllib import error as urllib_error
from urllib import request as urllib_request

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.module_loading import import_string

logger = logging.getLogger("apps.common.national_registry")


@dataclass(frozen=True)
class NationalVerificationResult:
    verified: bool
    detail: str = ""


class NationalIdentityBackend(ABC):
    """Abstract backend for verifying phone ownership against national registry (e.g. Shahkar)."""

    @abstractmethod
    def verify_phone_ownership(
        self,
        *,
        phone: str,
        person_type: str,
        national_id: str,
    ) -> NationalVerificationResult:
        """Verify that `phone` is registered for `national_id` under `person_type`."""


class MockNationalIdentityBackend(NationalIdentityBackend):
    """Development/local national registry backend when no live Shahkar API is configured."""

    def verify_phone_ownership(
        self,
        *,
        phone: str,
        person_type: str,
        national_id: str,
    ) -> NationalVerificationResult:
        fail_phones = set(getattr(settings, "NATIONAL_IDENTITY_MOCK_FAIL_PHONES", []) or [])
        logger.info(
            "[NationalRegistry][mock] phone=%s person_type=%s national_id=%s",
            phone,
            person_type,
            national_id,
        )
        if phone in fail_phones:
            detail = (
                "شماره موبایل واردشده در سامانه ملی برای این شناسه ملی شرکت ثبت نشده است."
                if person_type == "legal"
                else "شماره موبایل واردشده در سامانه ملی متعلق به این کد ملی نیست."
            )
            return NationalVerificationResult(verified=False, detail=detail)
        return NationalVerificationResult(verified=True)


class HttpNationalIdentityBackend(NationalIdentityBackend):
    """HTTP adapter for external Shahkar / legal entity registry verification endpoints."""

    def verify_phone_ownership(
        self,
        *,
        phone: str,
        person_type: str,
        national_id: str,
    ) -> NationalVerificationResult:
        api_url = getattr(settings, "NATIONAL_IDENTITY_API_URL", "").strip()
        if not api_url:
            raise ImproperlyConfigured(
                "NATIONAL_IDENTITY_API_URL must be configured when using 'http' backend."
            )

        headers = {"Content-Type": "application/json"}
        token = getattr(settings, "NATIONAL_IDENTITY_API_TOKEN", "").strip()
        if token:
            headers["Authorization"] = f"Bearer {token}"

        payload = json.dumps(
            {
                "phone": phone,
                "person_type": person_type,
                "national_id": national_id,
            }
        ).encode("utf-8")

        req = urllib_request.Request(api_url, data=payload, headers=headers, method="POST")
        try:
            with urllib_request.urlopen(req, timeout=10) as resp:
                body = json.loads(resp.read().decode("utf-8") or "{}")
        except (urllib_error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            logger.warning("National registry verification request failed: %s", exc)
            return NationalVerificationResult(
                verified=False,
                detail="امکان استعلام از سامانه ملی در حال حاضر وجود ندارد. لطفاً کمی بعد دوباره تلاش کنید.",
            )

        is_verified = bool(body.get("verified"))
        if is_verified:
            return NationalVerificationResult(verified=True)

        default_msg = (
            "شماره موبایل واردشده در سامانه ملی برای این شناسه ملی شرکت ثبت نشده است."
            if person_type == "legal"
            else "شماره موبایل واردشده در سامانه ملی متعلق به این کد ملی نیست."
        )
        return NationalVerificationResult(
            verified=False,
            detail=str(body.get("detail") or default_msg),
        )


NATIONAL_IDENTITY_BACKENDS: dict[str, type[NationalIdentityBackend]] = {
    "mock": MockNationalIdentityBackend,
    "http": HttpNationalIdentityBackend,
}


def get_national_identity_backend() -> NationalIdentityBackend:
    """Instantiate configured national identity registry backend."""
    configured = getattr(settings, "NATIONAL_IDENTITY_BACKEND", "mock").strip()
    key = configured.lower()

    if key in NATIONAL_IDENTITY_BACKENDS:
        return NATIONAL_IDENTITY_BACKENDS[key]()

    if "." in configured:
        try:
            backend_cls = import_string(configured)
        except ImportError as exc:
            raise ImproperlyConfigured(
                f"Could not import national identity backend '{configured}'."
            ) from exc
        if not issubclass(backend_cls, NationalIdentityBackend):
            raise ImproperlyConfigured(
                f"Backend '{configured}' must subclass NationalIdentityBackend."
            )
        return backend_cls()

    raise ImproperlyConfigured(f"Unknown NATIONAL_IDENTITY_BACKEND '{configured}'.")
