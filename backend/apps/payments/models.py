import base64
import hashlib
import re

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models
from django.db.models import Q

_DIGIT_TRANS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def _fernet_instance() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def normalize_iranian_iban(raw_iban: str) -> str:
    cleaned = re.sub(r"[\s\-_]+", "", str(raw_iban or "").translate(_DIGIT_TRANS)).upper()
    if not re.fullmatch(r"IR\d{24}", cleaned):
        raise ValueError("شماره شبا باید با IR شروع شود و شامل ۲۴ رقم معتبر باشد.")
    return cleaned


def mask_iban(iban: str) -> str:
    if len(iban) < 8:
        return "****"
    return f"{iban[:4]}{'*' * (len(iban) - 8)}{iban[-4:]}"


def encrypt_iban(iban: str) -> str:
    return _fernet_instance().encrypt(iban.encode("utf-8")).decode("ascii")


def decrypt_iban(token: str) -> str:
    if not token:
        return ""
    try:
        return _fernet_instance().decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return ""


class Wallet(models.Model):
    """Wallet ledger account for user, room escrow, or platform commission."""

    class OwnerType(models.TextChoices):
        USER = "user", "کاربر"
        ROOM = "room", "اتاق کار (امانی)"
        PLATFORM = "platform", "پلتفرم (کمیسیون)"

    owner_type = models.CharField(max_length=16, choices=OwnerType.choices)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="wallet",
    )
    room = models.OneToOneField(
        "chat.WorkRoom",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="wallet",
    )
    balance = models.BigIntegerField(default=0)
    currency = models.CharField(max_length=12, default="TOMAN")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(balance__gte=0),
                name="wallet_balance_non_negative",
            ),
            models.UniqueConstraint(
                fields=["owner_type"],
                condition=Q(owner_type="platform"),
                name="unique_platform_wallet",
            ),
        ]

    def __str__(self) -> str:
        if self.owner_type == self.OwnerType.USER and self.user_id:
            return f"Wallet(user={self.user_id}, {self.balance} {self.currency})"
        if self.owner_type == self.OwnerType.ROOM and self.room_id:
            return f"Wallet(room={self.room_id}, {self.balance} {self.currency})"
        return f"Wallet(platform, {self.balance} {self.currency})"


class Transaction(models.Model):
    """Immutable append-only ledger transaction backing every Wallet balance change."""

    class Type(models.TextChoices):
        TOPUP = "topup", "شارژ کیف پول"
        DEPOSIT_HOLD = "deposit_hold", "نگهداری امانی بیعانه"
        DEPOSIT_RELEASE = "deposit_release", "آزادسازی بیعانه"
        PAYMENT_HOLD = "payment_hold", "نگهداری امانی مبلغ کار"
        PAYMENT_RELEASE = "payment_release", "آزادسازی مبلغ نهایی"
        REFUND = "refund", "بازگشت وجه"
        FEE = "fee", "کمیسیون پلتفرم"
        WITHDRAW = "withdraw", "برداشت از کیف پول"

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار"
        SUCCEEDED = "succeeded", "موفق"
        FAILED = "failed", "ناموفق"

    wallet = models.ForeignKey(
        Wallet,
        on_delete=models.PROTECT,
        related_name="transactions",
    )
    amount = models.BigIntegerField()
    type = models.CharField(max_length=24, choices=Type.choices)
    related_room = models.ForeignKey(
        "chat.WorkRoom",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    related_request_id = models.PositiveBigIntegerField(null=True, blank=True)
    idempotency_key = models.CharField(max_length=128, unique=True)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.SUCCEEDED,
    )
    balance_after = models.BigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    meta = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["wallet", "-id"]),
            models.Index(fields=["related_room", "-id"]),
        ]

    def __str__(self) -> str:
        return f"Tx #{self.id} ({self.type}, {self.amount:+d}, wallet={self.wallet_id})"


class GatewayPayment(models.Model):
    """Server-side record of a gateway top-up session; verify trusts only server amount."""

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار پرداخت"
        PAID = "paid", "پرداخت‌شده در درگاه"
        FAILED = "failed", "ناموفق"
        VERIFIED = "verified", "تایید و شارژشده"

    authority = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="gateway_payments",
    )
    amount = models.PositiveBigIntegerField()
    gateway_name = models.CharField(max_length=40, default="fake")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    ref_id = models.CharField(max_length=80, blank=True, default="")
    idempotency_key = models.CharField(max_length=128, unique=True)
    redirect_room = models.ForeignKey(
        "chat.WorkRoom",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="gateway_payments",
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self) -> str:
        return f"GatewayPayment({self.authority}, {self.amount}, {self.status})"


class PaymentRequest(models.Model):
    """Escrow payment request inside a WorkRoom (deposit or final agreed amount)."""

    class Kind(models.TextChoices):
        DEPOSIT = "deposit", "بیعانه"
        FINAL = "final", "مبلغ نهایی کار"

    class Status(models.TextChoices):
        REQUESTED = "requested", "درخواست‌شده"
        FUNDED = "funded", "واریزشده به امانی"
        RELEASED = "released", "آزادشده"
        CANCELLED = "cancelled", "لغوشده"
        REFUNDED = "refunded", "بازگشت‌داده‌شده"
        DISPUTED = "disputed", "در اختلاف"

    room = models.ForeignKey(
        "chat.WorkRoom",
        on_delete=models.CASCADE,
        related_name="payment_requests",
    )
    kind = models.CharField(max_length=16, choices=Kind.choices)
    amount = models.PositiveBigIntegerField()
    funded_amount = models.PositiveBigIntegerField(default=0)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_payment_requests",
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.REQUESTED,
    )
    accepted_by_employer = models.BooleanField(default=False)
    funded_at = models.DateTimeField(null=True, blank=True)
    released_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["room", "kind", "status"]),
        ]

    def __str__(self) -> str:
        return f"PaymentRequest #{self.id} (room={self.room_id}, {self.kind}, {self.amount}, {self.status})"


class WithdrawRequest(models.Model):
    """Manual worker withdrawal request processed by admins in Django Admin."""

    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار بررسی"
        APPROVED = "approved", "تاییدشده"
        REJECTED = "rejected", "ردشده"
        PAID = "paid", "پرداخت‌شده"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="withdraw_requests",
    )
    amount = models.PositiveBigIntegerField()
    iban_masked = models.CharField(max_length=40)
    iban_encrypted = models.TextField()
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    admin_note = models.TextField(blank=True, default="")
    processed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self) -> str:
        return f"WithdrawRequest #{self.id} (user={self.user_id}, {self.amount}, {self.status})"


class Dispute(models.Model):
    """Minimal dispute record freezing room escrow until admin resolution."""

    class Status(models.TextChoices):
        OPEN = "open", "باز (در حال بررسی)"
        RELEASE_TO_WORKER = "release_to_worker", "آزادسازی به نفع نیروی کار"
        REFUND_TO_EMPLOYER = "refund_to_employer", "بازگشت به نفع کارفرما"
        SPLIT = "split", "تقسیم مبلغ بین طرفین"

    room = models.ForeignKey(
        "chat.WorkRoom",
        on_delete=models.CASCADE,
        related_name="disputes",
    )
    opened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="opened_disputes",
    )
    reason = models.CharField(max_length=160)
    description = models.TextField()
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.OPEN,
    )
    resolution_worker_amount = models.PositiveBigIntegerField(null=True, blank=True)
    resolution_note = models.TextField(blank=True, default="")
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self) -> str:
        return f"Dispute #{self.id} (room={self.room_id}, {self.status})"
