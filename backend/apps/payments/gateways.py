from abc import ABC, abstractmethod
from dataclasses import dataclass
import uuid

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.module_loading import import_string


class GatewayError(Exception):
    """Base error for payment gateway initialization or verification."""


class GatewayTamperedError(GatewayError):
    """Raised when callback/verification data does not match the server-side order."""


@dataclass(frozen=True)
class GatewayInitResult:
    authority: str
    gateway_url: str


@dataclass(frozen=True)
class GatewayVerifyResult:
    success: bool
    ref_id: str
    verified_amount: int
    error_message: str = ""


class PaymentGateway(ABC):
    """Abstract payment gateway interface (swappable for Zarinpal, IDPay, etc.)."""

    name: str = "base"

    @abstractmethod
    def create_payment(self, *, authority: str, amount: int, callback_url: str) -> GatewayInitResult:
        """Create a payment session on the provider and return the redirect URL."""

    @abstractmethod
    def verify_payment(self, *, order_amount: int, authority: str, params: dict) -> GatewayVerifyResult:
        """Verify payment status server-side against the provider without trusting client amounts."""


class FakeGateway(PaymentGateway):
    """Test/staging payment gateway pointing to /pay/fake."""

    name = "fake"

    def create_payment(self, *, authority: str, amount: int, callback_url: str) -> GatewayInitResult:
        if not (getattr(settings, "DEBUG", False) or getattr(settings, "FAKE_GATEWAY_ENABLED", False)):
            raise GatewayError("درگاه پرداخت آزمایشی در این محیط غیرفعال است.")
        return GatewayInitResult(
            authority=authority,
            gateway_url=f"/pay/fake?authority={authority}",
        )

    def verify_payment(self, *, order_amount: int, authority: str, params: dict) -> GatewayVerifyResult:
        if not (getattr(settings, "DEBUG", False) or getattr(settings, "FAKE_GATEWAY_ENABLED", False)):
            raise GatewayError("درگاه پرداخت آزمایشی در این محیط غیرفعال است.")

        # Never trust a client-supplied amount; reject immediately if tampered.
        supplied_amount = params.get("amount")
        if supplied_amount is not None and str(supplied_amount).strip() != "":
            try:
                parsed = int(supplied_amount)
            except (TypeError, ValueError) as exc:
                raise GatewayTamperedError("مبلغ بازگشتی از درگاه نامعتبر است.") from exc
            if parsed != order_amount:
                raise GatewayTamperedError("عدم تطابق مبلغ در تایید تراکنش درگاه.")

        raw_status = str(params.get("status", "OK")).strip().upper()
        if raw_status not in {"OK", "SUCCESS", "PAID", "1", "TRUE"}:
            return GatewayVerifyResult(
                success=False,
                ref_id="",
                verified_amount=0,
                error_message="پرداخت توسط کاربر یا درگاه لغو شد.",
            )

        ref_id = str(params.get("ref_id") or f"REF-{uuid.uuid4().hex[:10].upper()}")
        return GatewayVerifyResult(
            success=True,
            ref_id=ref_id,
            verified_amount=order_amount,
        )


def get_payment_gateway() -> PaymentGateway:
    configured = getattr(settings, "PAYMENT_GATEWAY_BACKEND", "fake").strip()
    if configured.lower() == "fake":
        return FakeGateway()

    try:
        cls = import_string(configured)
    except ImportError as exc:
        raise ImproperlyConfigured(f"Could not import PaymentGateway '{configured}'.") from exc

    if not issubclass(cls, PaymentGateway):
        raise ImproperlyConfigured(f"PaymentGateway '{configured}' must subclass PaymentGateway.")
    return cls()
