from contextlib import contextmanager
import threading

from django.db import connection, transaction
from django.db.models import Sum

from apps.payments.models import Transaction, Wallet

_SQLITE_LEDGER_LOCK = threading.RLock()


@contextmanager
def ledger_write_guard():
    """Serialize write transactions on SQLite where SELECT FOR UPDATE is a no-op."""
    if connection.vendor == "sqlite":
        with _SQLITE_LEDGER_LOCK:
            yield
    else:
        yield


class LedgerError(Exception):
    """Base error for wallet ledger operations."""


class InsufficientFundsError(LedgerError):
    """Raised when a debit would make a wallet balance negative."""


def get_or_create_user_wallet(user) -> Wallet:
    wallet, _ = Wallet.objects.get_or_create(
        user=user,
        defaults={"owner_type": Wallet.OwnerType.USER, "currency": "TOMAN"},
    )
    return wallet


def get_or_create_room_wallet(room) -> Wallet:
    wallet, _ = Wallet.objects.get_or_create(
        room=room,
        defaults={"owner_type": Wallet.OwnerType.ROOM, "currency": "TOMAN"},
    )
    return wallet


def get_or_create_platform_wallet() -> Wallet:
    wallet, _ = Wallet.objects.get_or_create(
        owner_type=Wallet.OwnerType.PLATFORM,
        defaults={"currency": "TOMAN"},
    )
    return wallet


def record_transaction(
    *,
    wallet_id: int,
    amount: int,
    tx_type: str,
    idempotency_key: str,
    related_room=None,
    related_request_id: int | None = None,
    meta: dict | None = None,
) -> Transaction:
    """Append an immutable succeeded Transaction and atomically update Wallet.balance."""
    if not isinstance(amount, int) or isinstance(amount, bool):
        raise LedgerError("مبلغ تراکنش باید عدد صحیح باشد.")
    if amount == 0:
        raise LedgerError("مبلغ تراکنش نمی‌تواند صفر باشد.")
    if not idempotency_key:
        raise LedgerError("کلید یکتا (idempotency_key) الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        existing = Transaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing is not None:
            return existing

        wallet = Wallet.objects.select_for_update().get(pk=wallet_id)
        next_balance = wallet.balance + amount
        if next_balance < 0:
            raise InsufficientFundsError("موجودی کیف پول کافی نیست.")

        wallet.balance = next_balance
        wallet.save(update_fields=["balance", "updated_at"])

        return Transaction.objects.create(
            wallet=wallet,
            amount=amount,
            type=tx_type,
            related_room=related_room,
            related_request_id=related_request_id,
            idempotency_key=idempotency_key,
            status=Transaction.Status.SUCCEEDED,
            balance_after=next_balance,
            meta=meta or {},
        )


def transfer_between_wallets(
    *,
    from_wallet_id: int,
    to_wallet_id: int,
    amount: int,
    out_type: str,
    in_type: str,
    idempotency_key: str,
    related_room=None,
    related_request_id: int | None = None,
    meta: dict | None = None,
) -> tuple[Transaction, Transaction]:
    """Atomically debit source wallet and credit destination wallet with deadlock-safe lock ordering."""
    if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
        raise LedgerError("مبلغ انتقال باید عدد صحیح مثبت باشد.")
    if from_wallet_id == to_wallet_id:
        raise LedgerError("کیف پول مبدأ و مقصد نمی‌توانند یکسان باشند.")
    if not idempotency_key:
        raise LedgerError("کلید یکتا (idempotency_key) الزامی است.")

    out_key = f"{idempotency_key}:out"
    in_key = f"{idempotency_key}:in"

    with ledger_write_guard(), transaction.atomic():
        existing_out = Transaction.objects.filter(idempotency_key=out_key).first()
        existing_in = Transaction.objects.filter(idempotency_key=in_key).first()
        if existing_out is not None and existing_in is not None:
            return existing_out, existing_in

        first_id, second_id = sorted((from_wallet_id, to_wallet_id))
        locked_first = Wallet.objects.select_for_update().get(pk=first_id)
        locked_second = Wallet.objects.select_for_update().get(pk=second_id)

        from_wallet = locked_first if locked_first.id == from_wallet_id else locked_second
        to_wallet = locked_second if locked_second.id == to_wallet_id else locked_first

        if from_wallet.balance - amount < 0:
            raise InsufficientFundsError("موجودی کیف پول کافی نیست.")

        from_next = from_wallet.balance - amount
        to_next = to_wallet.balance + amount

        from_wallet.balance = from_next
        from_wallet.save(update_fields=["balance", "updated_at"])

        to_wallet.balance = to_next
        to_wallet.save(update_fields=["balance", "updated_at"])

        tx_out = Transaction.objects.create(
            wallet=from_wallet,
            amount=-amount,
            type=out_type,
            related_room=related_room,
            related_request_id=related_request_id,
            idempotency_key=out_key,
            status=Transaction.Status.SUCCEEDED,
            balance_after=from_next,
            meta=meta or {},
        )
        tx_in = Transaction.objects.create(
            wallet=to_wallet,
            amount=amount,
            type=in_type,
            related_room=related_room,
            related_request_id=related_request_id,
            idempotency_key=in_key,
            status=Transaction.Status.SUCCEEDED,
            balance_after=to_next,
            meta=meta or {},
        )
        return tx_out, tx_in


def reconcile_wallets() -> list[dict]:
    """Compare cached Wallet.balance against SUM(succeeded Transaction.amount) for all wallets."""
    mismatches: list[dict] = []
    for wallet in Wallet.objects.all().order_by("id"):
        agg = Transaction.objects.filter(
            wallet=wallet,
            status=Transaction.Status.SUCCEEDED,
        ).aggregate(total=Sum("amount"))
        computed = int(agg["total"] or 0)
        if wallet.balance != computed:
            mismatches.append(
                {
                    "wallet_id": wallet.id,
                    "owner_type": wallet.owner_type,
                    "cached_balance": wallet.balance,
                    "ledger_sum": computed,
                    "diff": wallet.balance - computed,
                }
            )
    return mismatches
