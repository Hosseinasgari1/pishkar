from datetime import timedelta
import uuid

from django.conf import settings
from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone

from apps.chat.models import Message, WorkRoom
from apps.chat.services import send_message
from apps.payments.gateways import GatewayError, get_payment_gateway
from apps.payments.models import (
    Dispute,
    GatewayPayment,
    PaymentRequest,
    Transaction,
    Wallet,
    WithdrawRequest,
    encrypt_iban,
    mask_iban,
    normalize_iranian_iban,
)
from apps.payments.services.ledger import (
    InsufficientFundsError,
    get_or_create_platform_wallet,
    get_or_create_room_wallet,
    get_or_create_user_wallet,
    ledger_write_guard,
    record_transaction,
    transfer_between_wallets,
)


class EscrowWorkflowError(Exception):
    """Base domain error for payment requests, escrow, withdrawals, and disputes."""


class EscrowPermissionError(EscrowWorkflowError):
    """Raised when user lacks role/membership permission for a financial action."""


def format_toman(amount: int) -> str:
    return f"{int(amount):,} تومان".replace(",", "٬")


def _post_room_system_message(room_id: int, body: str, meta: dict | None = None) -> None:
    send_message(
        room_id=room_id,
        sender=None,
        body=body,
        kind=Message.Kind.SYSTEM,
        meta=meta or {},
    )


def _get_locked_room(room_id: int) -> WorkRoom:
    room = (
        WorkRoom.objects.select_for_update()
        .select_related("employer", "worker", "request")
        .filter(pk=room_id)
        .first()
    )
    if room is None:
        raise EscrowPermissionError("اتاق کار یافت نشد.")
    return room


def start_wallet_topup(
    *,
    user,
    amount: int,
    idempotency_key: str,
    redirect_room_id: int | None = None,
) -> tuple[GatewayPayment, str]:
    if not isinstance(amount, int) or isinstance(amount, bool) or amount < 1000:
        raise EscrowWorkflowError("مبلغ شارژ باید حداقل ۱٬۰۰۰ تومان (عدد صحیح) باشد.")
    if not idempotency_key:
        raise EscrowWorkflowError("هدر Idempotency-Key الزامی است.")

    gateway = get_payment_gateway()
    with ledger_write_guard(), transaction.atomic():
        existing = GatewayPayment.objects.filter(idempotency_key=idempotency_key).first()
        if existing is not None:
            if existing.user_id != user.id:
                raise EscrowPermissionError("دسترسی نامعتبر به تراکنش.")
            init_res = gateway.create_payment(
                authority=existing.authority,
                amount=existing.amount,
                callback_url="/api/payments/callback/",
            )
            return existing, init_res.gateway_url

        redirect_room = None
        if redirect_room_id is not None:
            redirect_room = WorkRoom.objects.filter(pk=redirect_room_id).first()
            if redirect_room is None or user.id not in {
                redirect_room.employer_id,
                redirect_room.worker_id,
            }:
                raise EscrowPermissionError("دسترسی به اتاق کار نامعتبر است.")

        authority = f"GW-{uuid.uuid4().hex[:16].upper()}"
        init_res = gateway.create_payment(
            authority=authority,
            amount=amount,
            callback_url="/api/payments/callback/",
        )
        order = GatewayPayment.objects.create(
            authority=init_res.authority,
            user=user,
            amount=amount,
            gateway_name=gateway.name,
            status=GatewayPayment.Status.PENDING,
            idempotency_key=idempotency_key,
            redirect_room=redirect_room,
        )
        return order, init_res.gateway_url


def complete_gateway_callback(*, authority: str, params: dict) -> GatewayPayment:
    if not authority:
        raise EscrowWorkflowError("کد پیگیری درگاه (authority) ارسال نشده است.")

    gateway = get_payment_gateway()
    with ledger_write_guard(), transaction.atomic():
        order = GatewayPayment.objects.select_for_update().select_related("user").filter(
            authority=authority
        ).first()
        if order is None:
            raise EscrowWorkflowError("سفارش پرداخت یافت نشد.")

        if order.status == GatewayPayment.Status.VERIFIED:
            return order

        verify_res = gateway.verify_payment(
            order_amount=order.amount,
            authority=order.authority,
            params=params,
        )
        if not verify_res.success:
            order.status = GatewayPayment.Status.FAILED
            order.save(update_fields=["status"])
            return order

        wallet = get_or_create_user_wallet(order.user)
        record_transaction(
            wallet_id=wallet.id,
            amount=verify_res.verified_amount,
            tx_type=Transaction.Type.TOPUP,
            idempotency_key=f"topup:{order.authority}",
            related_request_id=order.id,
            meta={"authority": order.authority, "ref_id": verify_res.ref_id, "gateway": order.gateway_name},
        )
        order.status = GatewayPayment.Status.VERIFIED
        order.ref_id = verify_res.ref_id
        order.verified_at = timezone.now()
        order.save(update_fields=["status", "ref_id", "verified_at"])
        return order


def request_payment(
    *,
    room_id: int,
    worker,
    kind: str,
    amount: int,
) -> PaymentRequest:
    if kind not in {PaymentRequest.Kind.DEPOSIT, PaymentRequest.Kind.FINAL}:
        raise EscrowWorkflowError("نوع درخواست پرداخت باید بیعانه یا مبلغ نهایی باشد.")
    if not isinstance(amount, int) or isinstance(amount, bool) or amount < 1000:
        raise EscrowWorkflowError("مبلغ باید حداقل ۱٬۰۰۰ تومان (عدد صحیح) باشد.")

    now = timezone.now()
    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if room.worker_id != worker.id:
            raise EscrowPermissionError("فقط نیروی کار همین اتاق می‌تواند درخواست مبلغ ثبت کند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("این اتاق کار فعال نیست.")
        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("در زمان باز بودن اختلاف امکان ثبت درخواست جدید وجود ندارد.")

        if kind == PaymentRequest.Kind.DEPOSIT:
            if PaymentRequest.objects.filter(
                room=room,
                kind=PaymentRequest.Kind.DEPOSIT,
                status__in=[
                    PaymentRequest.Status.REQUESTED,
                    PaymentRequest.Status.FUNDED,
                    PaymentRequest.Status.RELEASED,
                    PaymentRequest.Status.DISPUTED,
                ],
            ).exists():
                raise EscrowWorkflowError("درخواست بیعانه قبلاً برای این اتاق ثبت شده است.")
            timeout_hours = int(getattr(settings, "DEPOSIT_CONFIRM_TIMEOUT_HOURS", 24))
            expires_at = now + timedelta(hours=timeout_hours)
            room.deposit_requested_amount = amount
            room.save(update_fields=["deposit_requested_amount"])
        else:
            if PaymentRequest.objects.filter(
                room=room,
                kind=PaymentRequest.Kind.FINAL,
                status__in=[
                    PaymentRequest.Status.FUNDED,
                    PaymentRequest.Status.RELEASED,
                    PaymentRequest.Status.DISPUTED,
                ],
            ).exists():
                raise EscrowWorkflowError("مبلغ نهایی این اتاق قبلاً واریز یا آزاد شده است.")

            # Cancel previous un-funded final request if worker updates agreed price before funding
            PaymentRequest.objects.filter(
                room=room,
                kind=PaymentRequest.Kind.FINAL,
                status=PaymentRequest.Status.REQUESTED,
            ).update(status=PaymentRequest.Status.CANCELLED)

            deposit_covered = _get_covered_deposit_amount(room)
            if amount < deposit_covered:
                raise EscrowWorkflowError(
                    f"مبلغ نهایی نمی‌تواند کمتر از بیعانه ثبت‌شده ({format_toman(deposit_covered)}) باشد."
                )
            expires_at = None
            room.agreed_amount = amount
            room.save(update_fields=["agreed_amount"])

        pr = PaymentRequest.objects.create(
            room=room,
            kind=kind,
            amount=amount,
            requested_by=worker,
            status=PaymentRequest.Status.REQUESTED,
            expires_at=expires_at,
        )

        label = "بیعانه" if kind == PaymentRequest.Kind.DEPOSIT else "مبلغ نهایی کار"
        _post_room_system_message(
            room.id,
            f"درخواست {label} به مبلغ {format_toman(amount)} ثبت شد.",
            meta={
                "event": "payment_requested",
                "payment_request_id": pr.id,
                "kind": kind,
                "amount": amount,
            },
        )
        return pr


def _get_covered_deposit_amount(room: WorkRoom) -> int:
    total = (
        PaymentRequest.objects.filter(
            room=room,
            kind=PaymentRequest.Kind.DEPOSIT,
            status__in=[
                PaymentRequest.Status.FUNDED,
                PaymentRequest.Status.RELEASED,
                PaymentRequest.Status.DISPUTED,
            ],
        ).aggregate(total=Sum("funded_amount"))["total"]
        or 0
    )
    return int(total)


def accept_payment_request(*, pr_id: int, employer) -> PaymentRequest:
    with ledger_write_guard(), transaction.atomic():
        pr = get_object_or_404(
            PaymentRequest.objects.select_for_update().select_related("room"),
            pk=pr_id,
        )
        room = _get_locked_room(pr.room_id)
        if room.employer_id != employer.id:
            raise EscrowPermissionError("فقط کارفرمای همین اتاق می‌تواند مبلغ را تایید کند.")
        if pr.status != PaymentRequest.Status.REQUESTED:
            raise EscrowWorkflowError("این درخواست در وضعیت تایید قرار ندارد.")

        if not pr.accepted_by_employer:
            pr.accepted_by_employer = True
            pr.save(update_fields=["accepted_by_employer", "updated_at"])
            label = "بیعانه" if pr.kind == PaymentRequest.Kind.DEPOSIT else "مبلغ نهایی"
            _post_room_system_message(
                room.id,
                f"کارفرما درخواست {label} به مبلغ {format_toman(pr.amount)} را تایید کرد.",
                meta={"event": "payment_accepted", "payment_request_id": pr.id},
            )
        return pr


def fund_payment_request(*, pr_id: int, employer, idempotency_key: str) -> PaymentRequest:
    if not idempotency_key:
        raise EscrowWorkflowError("هدر Idempotency-Key الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        pr = get_object_or_404(
            PaymentRequest.objects.select_for_update().select_related("room"),
            pk=pr_id,
        )
        room = _get_locked_room(pr.room_id)
        if room.employer_id != employer.id:
            raise EscrowPermissionError("فقط کارفرمای همین اتاق می‌تواند مبلغ را به حساب امانی واریز کند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("اتاق کار فعال نیست.")
        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("به دلیل اختلاف باز امکان واریز وجود ندارد.")

        tx_key = f"fund:{pr.id}:{idempotency_key}"
        if pr.status == PaymentRequest.Status.FUNDED:
            # Idempotent replay if same key already funded this request
            if Transaction.objects.filter(idempotency_key=f"{tx_key}:out").exists():
                return pr
            raise EscrowWorkflowError("این درخواست قبلاً واریز شده است.")

        if pr.status != PaymentRequest.Status.REQUESTED:
            raise EscrowWorkflowError("این درخواست در وضعیت قابل پرداخت نیست.")

        if pr.kind == PaymentRequest.Kind.DEPOSIT:
            payable = pr.amount
            out_type = Transaction.Type.DEPOSIT_HOLD
            in_type = Transaction.Type.DEPOSIT_HOLD
        else:
            covered_deposit = _get_covered_deposit_amount(room)
            payable = max(0, pr.amount - covered_deposit)
            out_type = Transaction.Type.PAYMENT_HOLD
            in_type = Transaction.Type.PAYMENT_HOLD

        employer_wallet = get_or_create_user_wallet(room.employer)
        room_wallet = get_or_create_room_wallet(room)

        if payable > 0:
            transfer_between_wallets(
                from_wallet_id=employer_wallet.id,
                to_wallet_id=room_wallet.id,
                amount=payable,
                out_type=out_type,
                in_type=in_type,
                idempotency_key=tx_key,
                related_room=room,
                related_request_id=pr.id,
                meta={"payment_request_id": pr.id, "kind": pr.kind},
            )

        pr.status = PaymentRequest.Status.FUNDED
        pr.accepted_by_employer = True
        pr.funded_amount = payable
        pr.funded_at = timezone.now()
        pr.save(update_fields=["status", "accepted_by_employer", "funded_amount", "funded_at", "updated_at"])

        label = "بیعانه" if pr.kind == PaymentRequest.Kind.DEPOSIT else "مبلغ نهایی"
        _post_room_system_message(
            room.id,
            f"مبلغ {format_toman(payable)} بابت {label} به حساب امانی اتاق واریز شد.",
            meta={"event": "payment_funded", "payment_request_id": pr.id, "amount": payable},
        )
        return pr


def mark_worker_arrived(*, room_id: int, worker) -> WorkRoom:
    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if room.worker_id != worker.id:
            raise EscrowPermissionError("فقط نیروی کار همین اتاق می‌تواند اعلام حضور کند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("اتاق کار فعال نیست.")
        if room.worker_arrived_at is None:
            room.worker_arrived_at = timezone.now()
            room.save(update_fields=["worker_arrived_at"])
            _post_room_system_message(
                room.id,
                "نیروی کار حضور و آمادگی خود برای شروع کار را اعلام کرد.",
                meta={"event": "worker_arrived"},
            )
        return room


def confirm_worker_arrival(*, room_id: int, employer, idempotency_key: str) -> WorkRoom:
    if not idempotency_key:
        raise EscrowWorkflowError("هدر Idempotency-Key الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if room.employer_id != employer.id:
            raise EscrowPermissionError("فقط کارفرمای همین اتاق می‌تواند حضور را تایید کند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("اتاق کار فعال نیست.")
        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("به دلیل اختلاف باز، آزادسازی بیعانه متوقف است.")
        if room.worker_arrived_at is None:
            raise EscrowWorkflowError("ابتدا نیروی کار باید حضور و آمادگی شروع خود را اعلام کند.")

        if room.arrival_confirmed_at is None:
            room.arrival_confirmed_at = timezone.now()
            room.save(update_fields=["arrival_confirmed_at"])

        deposit_pr = (
            PaymentRequest.objects.select_for_update()
            .filter(
                room=room,
                kind=PaymentRequest.Kind.DEPOSIT,
                status=PaymentRequest.Status.FUNDED,
            )
            .first()
        )
        if deposit_pr is not None:
            room_wallet = get_or_create_room_wallet(room)
            worker_wallet = get_or_create_user_wallet(room.worker)
            release_amount = deposit_pr.funded_amount
            if release_amount > 0:
                transfer_between_wallets(
                    from_wallet_id=room_wallet.id,
                    to_wallet_id=worker_wallet.id,
                    amount=release_amount,
                    out_type=Transaction.Type.DEPOSIT_RELEASE,
                    in_type=Transaction.Type.DEPOSIT_RELEASE,
                    idempotency_key=f"deposit_release:{deposit_pr.id}:{idempotency_key}",
                    related_room=room,
                    related_request_id=deposit_pr.id,
                    meta={"payment_request_id": deposit_pr.id},
                )
            deposit_pr.status = PaymentRequest.Status.RELEASED
            deposit_pr.released_at = timezone.now()
            deposit_pr.save(update_fields=["status", "released_at", "updated_at"])
            _post_room_system_message(
                room.id,
                f"حضور نیروی کار تایید شد و بیعانه به مبلغ {format_toman(release_amount)} به کیف پول نیرو آزاد گردید.",
                meta={"event": "deposit_released", "payment_request_id": deposit_pr.id, "amount": release_amount},
            )
        else:
            _post_room_system_message(
                room.id,
                "حضور نیروی کار توسط کارفرما تایید شد.",
                meta={"event": "arrival_confirmed"},
            )
        return room


def mark_room_done(*, room_id: int, worker) -> WorkRoom:
    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if room.worker_id != worker.id:
            raise EscrowPermissionError("فقط نیروی کار همین اتاق می‌تواند اتمام کار را ثبت کند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("اتاق کار فعال نیست.")
        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("به دلیل وجود اختلاف باز امکان ثبت اتمام کار وجود ندارد.")

        if room.worker_marked_done_at is None:
            room.worker_marked_done_at = timezone.now()
            room.save(update_fields=["worker_marked_done_at"])
            auto_hours = int(getattr(settings, "FINAL_RELEASE_AUTO_HOURS", 72))
            _post_room_system_message(
                room.id,
                f"نیروی کار اتمام کار را اعلام کرد. در صورت عدم تایید یا ثبت اختلاف ظرف {auto_hours} ساعت، وجه امانی به‌صورت خودکار آزاد می‌شود.",
                meta={"event": "worker_marked_done"},
            )
        return room


def _compute_fee_and_payout(room: WorkRoom, final_pr: PaymentRequest, held_in_room: int) -> tuple[int, int]:
    fee_percent = max(0, min(100, int(getattr(settings, "PLATFORM_FEE_PERCENT", 0))))
    basis_amount = max(final_pr.amount, held_in_room)
    fee = (basis_amount * fee_percent) // 100
    if fee > held_in_room:
        fee = held_in_room
    payout = held_in_room - fee
    return payout, fee


def release_final_payment(
    *,
    room_id: int,
    employer,
    idempotency_key: str,
    allow_auto: bool = False,
) -> WorkRoom:
    if not idempotency_key:
        raise EscrowWorkflowError("هدر Idempotency-Key الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if not allow_auto and (employer is None or room.employer_id != employer.id):
            raise EscrowPermissionError("فقط کارفرمای همین اتاق می‌تواند وجه نهایی را آزاد کند.")

        if room.status == WorkRoom.Status.COMPLETED:
            final_pr = PaymentRequest.objects.filter(
                room=room,
                kind=PaymentRequest.Kind.FINAL,
                status=PaymentRequest.Status.RELEASED,
            ).first()
            if final_pr and Transaction.objects.filter(
                idempotency_key=f"final_release:{final_pr.id}:{idempotency_key}:worker:out"
            ).exists():
                return room
            raise EscrowWorkflowError("این اتاق قبلاً تکمیل و تسویه شده است.")

        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("این اتاق در وضعیت قابل تسویه نیست.")

        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("به دلیل اختلاف باز، وجه امانی فریز است.")

        if room.worker_marked_done_at is None:
            raise EscrowWorkflowError("ابتدا نیروی کار باید اتمام کار را اعلام کند.")

        final_pr = (
            PaymentRequest.objects.select_for_update()
            .filter(
                room=room,
                kind=PaymentRequest.Kind.FINAL,
                status=PaymentRequest.Status.FUNDED,
            )
            .first()
        )
        if final_pr is None:
            raise EscrowWorkflowError("ابتدا مبلغ نهایی کار باید به حساب امانی اتاق واریز شود.")

        room_wallet = get_or_create_room_wallet(room)
        worker_wallet = get_or_create_user_wallet(room.worker)
        platform_wallet = get_or_create_platform_wallet()

        # Also release any still-held deposit together with final payout so room escrow settles to 0
        still_funded_deposit = (
            PaymentRequest.objects.select_for_update()
            .filter(
                room=room,
                kind=PaymentRequest.Kind.DEPOSIT,
                status=PaymentRequest.Status.FUNDED,
            )
            .first()
        )

        held_amount = room_wallet.balance
        payout, fee = _compute_fee_and_payout(room, final_pr, held_amount)

        if payout > 0:
            transfer_between_wallets(
                from_wallet_id=room_wallet.id,
                to_wallet_id=worker_wallet.id,
                amount=payout,
                out_type=Transaction.Type.PAYMENT_RELEASE,
                in_type=Transaction.Type.PAYMENT_RELEASE,
                idempotency_key=f"final_release:{final_pr.id}:{idempotency_key}:worker",
                related_room=room,
                related_request_id=final_pr.id,
                meta={"payment_request_id": final_pr.id, "auto": allow_auto},
            )

        if fee > 0:
            transfer_between_wallets(
                from_wallet_id=room_wallet.id,
                to_wallet_id=platform_wallet.id,
                amount=fee,
                out_type=Transaction.Type.FEE,
                in_type=Transaction.Type.FEE,
                idempotency_key=f"final_release:{final_pr.id}:{idempotency_key}:fee",
                related_room=room,
                related_request_id=final_pr.id,
                meta={"payment_request_id": final_pr.id, "auto": allow_auto},
            )

        now = timezone.now()
        final_pr.status = PaymentRequest.Status.RELEASED
        final_pr.released_at = now
        final_pr.save(update_fields=["status", "released_at", "updated_at"])

        if still_funded_deposit is not None:
            still_funded_deposit.status = PaymentRequest.Status.RELEASED
            still_funded_deposit.released_at = now
            still_funded_deposit.save(update_fields=["status", "released_at", "updated_at"])

        room.status = WorkRoom.Status.COMPLETED
        room.completed_at = now
        room.save(update_fields=["status", "completed_at"])

        prefix = "آزادسازی خودکار (۷۲ ساعت):" if allow_auto else "کار توسط کارفرما تایید و تسویه شد."
        fee_note = f" (کمیسیون پلتفرم: {format_toman(fee)})" if fee > 0 else ""
        _post_room_system_message(
            room.id,
            f"{prefix} مبلغ {format_toman(payout)} به کیف پول نیروی کار واریز شد{fee_note}.",
            meta={"event": "final_released", "payout": payout, "fee": fee, "auto": allow_auto},
        )
        return room


def cancel_room(*, room_id: int, user, idempotency_key: str) -> WorkRoom:
    if not idempotency_key:
        raise EscrowWorkflowError("هدر Idempotency-Key الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if user.id not in {room.employer_id, room.worker_id}:
            raise EscrowPermissionError("شما عضو این اتاق نیستید.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("این اتاق قابل لغو نیست.")

        has_started = bool(
            room.worker_arrived_at
            or room.arrival_confirmed_at
            or room.worker_marked_done_at
            or PaymentRequest.objects.filter(
                room=room,
                status=PaymentRequest.Status.RELEASED,
            ).exists()
        )
        if has_started:
            raise EscrowWorkflowError(
                "پس از شروع کار یا آزادسازی بیعانه، لغو مستقیم مجاز نیست؛ لطفاً اختلاف ثبت کنید."
            )

        PaymentRequest.objects.filter(
            room=room,
            status=PaymentRequest.Status.REQUESTED,
        ).update(status=PaymentRequest.Status.CANCELLED)

        funded_prs = list(
            PaymentRequest.objects.select_for_update().filter(
                room=room,
                status=PaymentRequest.Status.FUNDED,
            )
        )
        room_wallet = get_or_create_room_wallet(room)
        employer_wallet = get_or_create_user_wallet(room.employer)
        refunded_total = 0

        for pr in funded_prs:
            refund_amt = min(pr.funded_amount, room_wallet.balance)
            if refund_amt > 0:
                transfer_between_wallets(
                    from_wallet_id=room_wallet.id,
                    to_wallet_id=employer_wallet.id,
                    amount=refund_amt,
                    out_type=Transaction.Type.REFUND,
                    in_type=Transaction.Type.REFUND,
                    idempotency_key=f"refund:{room.id}:{pr.id}:{idempotency_key}",
                    related_room=room,
                    related_request_id=pr.id,
                    meta={"payment_request_id": pr.id},
                )
                refunded_total += refund_amt
            pr.status = PaymentRequest.Status.REFUNDED
            pr.save(update_fields=["status", "updated_at"])

        room.status = WorkRoom.Status.CANCELLED
        room.cancelled_at = timezone.now()
        room.save(update_fields=["status", "cancelled_at"])

        msg_text = (
            f"اتاق کار لغو شد و مبلغ {format_toman(refunded_total)} به کیف پول کارفرما بازگشت داده شد."
            if refunded_total > 0
            else "اتاق کار پیش از شروع لغو شد."
        )
        _post_room_system_message(room.id, msg_text, meta={"event": "room_cancelled", "refunded": refunded_total})
        return room


def open_dispute(*, room_id: int, user, reason: str, description: str) -> Dispute:
    cleaned_reason = (reason or "").strip()
    cleaned_desc = (description or "").strip()
    if not cleaned_reason or not cleaned_desc:
        raise EscrowWorkflowError("دلیل و شرح اختلاف الزامی است.")

    with ledger_write_guard(), transaction.atomic():
        room = _get_locked_room(room_id)
        if user.id not in {room.employer_id, room.worker_id}:
            raise EscrowPermissionError("فقط اعضای اتاق می‌توانند اختلاف ثبت کنند.")
        if room.status != WorkRoom.Status.ACTIVE:
            raise EscrowWorkflowError("این اتاق کار بسته شده است.")
        if Dispute.objects.filter(room=room, status=Dispute.Status.OPEN).exists():
            raise EscrowWorkflowError("یک اختلاف باز برای این اتاق در حال بررسی است.")

        PaymentRequest.objects.filter(
            room=room,
            status=PaymentRequest.Status.FUNDED,
        ).update(status=PaymentRequest.Status.DISPUTED)

        dispute = Dispute.objects.create(
            room=room,
            opened_by=user,
            reason=cleaned_reason[:160],
            description=cleaned_desc,
            status=Dispute.Status.OPEN,
        )
        _post_room_system_message(
            room.id,
            f"اختلاف ثبت شد ({dispute.reason}). مبالغ امانی تا تصمیم پشتیبانی/ادمین مسدود می‌ماند و پیام‌رسان باز است.",
            meta={"event": "dispute_opened", "dispute_id": dispute.id},
        )
        return dispute


def resolve_dispute(
    *,
    dispute_id: int,
    resolution: str,
    worker_amount: int | None = None,
    note: str = "",
) -> Dispute:
    if resolution not in {
        Dispute.Status.RELEASE_TO_WORKER,
        Dispute.Status.REFUND_TO_EMPLOYER,
        Dispute.Status.SPLIT,
    }:
        raise EscrowWorkflowError("نوع تصمیم اختلاف نامعتبر است.")

    with ledger_write_guard(), transaction.atomic():
        dispute = get_object_or_404(Dispute.objects.select_for_update(), pk=dispute_id)
        if dispute.status != Dispute.Status.OPEN:
            raise EscrowWorkflowError("این اختلاف قبلاً حل‌وفصل شده است.")

        room = _get_locked_room(dispute.room_id)
        room_wallet = get_or_create_room_wallet(room)
        worker_wallet = get_or_create_user_wallet(room.worker)
        employer_wallet = get_or_create_user_wallet(room.employer)
        held = room_wallet.balance

        if resolution == Dispute.Status.RELEASE_TO_WORKER:
            to_worker = held
            to_employer = 0
        elif resolution == Dispute.Status.REFUND_TO_EMPLOYER:
            to_worker = 0
            to_employer = held
        else:
            if worker_amount is None or worker_amount < 0 or worker_amount > held:
                raise EscrowWorkflowError(
                    f"مبلغ سهم نیروی کار در تقسیم باید بین ۰ تا {format_toman(held)} باشد."
                )
            to_worker = int(worker_amount)
            to_employer = held - to_worker

        if to_worker > 0:
            transfer_between_wallets(
                from_wallet_id=room_wallet.id,
                to_wallet_id=worker_wallet.id,
                amount=to_worker,
                out_type=Transaction.Type.PAYMENT_RELEASE,
                in_type=Transaction.Type.PAYMENT_RELEASE,
                idempotency_key=f"dispute:{dispute.id}:worker",
                related_room=room,
                related_request_id=dispute.id,
                meta={"dispute_id": dispute.id, "resolution": resolution},
            )

        if to_employer > 0:
            transfer_between_wallets(
                from_wallet_id=room_wallet.id,
                to_wallet_id=employer_wallet.id,
                amount=to_employer,
                out_type=Transaction.Type.REFUND,
                in_type=Transaction.Type.REFUND,
                idempotency_key=f"dispute:{dispute.id}:employer",
                related_room=room,
                related_request_id=dispute.id,
                meta={"dispute_id": dispute.id, "resolution": resolution},
            )

        now = timezone.now()
        disputed_prs = PaymentRequest.objects.select_for_update().filter(
            room=room,
            status=PaymentRequest.Status.DISPUTED,
        )
        if resolution == Dispute.Status.REFUND_TO_EMPLOYER:
            disputed_prs.update(status=PaymentRequest.Status.REFUNDED)
            room.status = WorkRoom.Status.CANCELLED
            room.cancelled_at = now
            room.save(update_fields=["status", "cancelled_at"])
        else:
            disputed_prs.update(status=PaymentRequest.Status.RELEASED, released_at=now)
            room.status = WorkRoom.Status.COMPLETED
            room.completed_at = now
            room.save(update_fields=["status", "completed_at"])

        dispute.status = resolution
        dispute.resolution_worker_amount = to_worker
        dispute.resolution_note = (note or "").strip()
        dispute.resolved_at = now
        dispute.save(
            update_fields=[
                "status",
                "resolution_worker_amount",
                "resolution_note",
                "resolved_at",
            ]
        )

        _post_room_system_message(
            room.id,
            f"اختلاف توسط ادمین بررسی و مختومه شد (سهم نیرو: {format_toman(to_worker)}، بازگشت به کارفرما: {format_toman(to_employer)}).",
            meta={"event": "dispute_resolved", "dispute_id": dispute.id, "resolution": resolution},
        )
        return dispute


def create_withdraw_request(*, user, amount: int, raw_iban: str) -> WithdrawRequest:
    min_withdraw = int(getattr(settings, "MIN_WITHDRAW_AMOUNT", 50000))
    if not isinstance(amount, int) or isinstance(amount, bool) or amount < min_withdraw:
        raise EscrowWorkflowError(f"حداقل مبلغ برداشت {format_toman(min_withdraw)} است.")

    try:
        iban = normalize_iranian_iban(raw_iban)
    except ValueError as exc:
        raise EscrowWorkflowError(str(exc)) from exc

    with ledger_write_guard(), transaction.atomic():
        wallet = get_or_create_user_wallet(user)
        wallet = Wallet.objects.select_for_update().get(pk=wallet.id)

        pending_sum = (
            WithdrawRequest.objects.filter(
                user=user,
                status__in=[WithdrawRequest.Status.PENDING, WithdrawRequest.Status.APPROVED],
            ).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        available = wallet.balance - int(pending_sum)
        if amount > available:
            raise InsufficientFundsError("موجودی قابل برداشت کافی نیست.")

        return WithdrawRequest.objects.create(
            user=user,
            amount=amount,
            iban_masked=mask_iban(iban),
            iban_encrypted=encrypt_iban(iban),
            status=WithdrawRequest.Status.PENDING,
        )


def approve_withdraw_request(*, withdraw_id: int, note: str = "") -> WithdrawRequest:
    with ledger_write_guard(), transaction.atomic():
        req = get_object_or_404(WithdrawRequest.objects.select_for_update(), pk=withdraw_id)
        if req.status != WithdrawRequest.Status.PENDING:
            raise EscrowWorkflowError("فقط درخواست‌های در انتظار قابل تایید هستند.")
        req.status = WithdrawRequest.Status.APPROVED
        if note:
            req.admin_note = note
        req.save(update_fields=["status", "admin_note", "updated_at"])
        return req


def reject_withdraw_request(*, withdraw_id: int, note: str = "") -> WithdrawRequest:
    with ledger_write_guard(), transaction.atomic():
        req = get_object_or_404(WithdrawRequest.objects.select_for_update(), pk=withdraw_id)
        if req.status not in {WithdrawRequest.Status.PENDING, WithdrawRequest.Status.APPROVED}:
            raise EscrowWorkflowError("درخواست‌های پرداخت‌شده قابل رد نیستند.")
        req.status = WithdrawRequest.Status.REJECTED
        if note:
            req.admin_note = note
        req.processed_at = timezone.now()
        req.save(update_fields=["status", "admin_note", "processed_at", "updated_at"])
        return req


def mark_withdraw_paid(*, withdraw_id: int, note: str = "") -> WithdrawRequest:
    with ledger_write_guard(), transaction.atomic():
        req = get_object_or_404(
            WithdrawRequest.objects.select_for_update().select_related("user"),
            pk=withdraw_id,
        )
        if req.status == WithdrawRequest.Status.PAID:
            return req
        if req.status not in {WithdrawRequest.Status.PENDING, WithdrawRequest.Status.APPROVED}:
            raise EscrowWorkflowError("این درخواست در وضعیت قابل پرداخت نیست.")

        wallet = get_or_create_user_wallet(req.user)
        record_transaction(
            wallet_id=wallet.id,
            amount=-req.amount,
            tx_type=Transaction.Type.WITHDRAW,
            idempotency_key=f"withdraw:{req.id}",
            related_request_id=req.id,
            meta={"iban_masked": req.iban_masked},
        )
        req.status = WithdrawRequest.Status.PAID
        req.processed_at = timezone.now()
        if note:
            req.admin_note = note
        req.save(update_fields=["status", "processed_at", "admin_note", "updated_at"])
        return req


def process_payment_timeouts() -> dict:
    """Auto-release overdue 72h completed jobs and expire/freeze overdue deposits."""
    now = timezone.now()
    auto_hours = int(getattr(settings, "FINAL_RELEASE_AUTO_HOURS", 72))
    auto_cutoff = now - timedelta(hours=auto_hours)
    deposit_hours = int(getattr(settings, "DEPOSIT_CONFIRM_TIMEOUT_HOURS", 24))
    arrival_confirm_cutoff = now - timedelta(hours=deposit_hours)

    auto_released = 0
    deposit_expired = 0
    deposit_disputed = 0

    # 1. Auto-release final payment 72h after worker_marked_done_at if no open dispute
    eligible_room_ids = list(
        WorkRoom.objects.filter(
            status=WorkRoom.Status.ACTIVE,
            worker_marked_done_at__isnull=False,
            worker_marked_done_at__lte=auto_cutoff,
            payment_requests__kind=PaymentRequest.Kind.FINAL,
            payment_requests__status=PaymentRequest.Status.FUNDED,
        )
        .exclude(disputes__status=Dispute.Status.OPEN)
        .values_list("id", flat=True)
        .distinct()
    )
    for rid in eligible_room_ids:
        try:
            release_final_payment(
                room_id=rid,
                employer=None,
                idempotency_key=f"auto_release_{rid}",
                allow_auto=True,
            )
            auto_released += 1
        except EscrowWorkflowError:
            pass

    # 2. Expire un-funded deposit requests past expires_at
    overdue_requested_ids = list(
        PaymentRequest.objects.filter(
            kind=PaymentRequest.Kind.DEPOSIT,
            status=PaymentRequest.Status.REQUESTED,
            expires_at__isnull=False,
            expires_at__lte=now,
        ).values_list("id", flat=True)
    )
    for pr_id in overdue_requested_ids:
        with ledger_write_guard(), transaction.atomic():
            pr = PaymentRequest.objects.select_for_update().filter(
                pk=pr_id, status=PaymentRequest.Status.REQUESTED
            ).first()
            if pr is None:
                continue
            pr.status = PaymentRequest.Status.CANCELLED
            pr.save(update_fields=["status", "updated_at"])
            _post_room_system_message(
                pr.room_id,
                "مهلت پرداخت درخواست بیعانه به پایان رسید و درخواست منقضی شد.",
                meta={"event": "deposit_expired", "payment_request_id": pr.id},
            )
            deposit_expired += 1

    # 3. Funded deposits whose worker arrival wasn't confirmed (or worker didn't arrive) past timeout -> dispute
    overdue_funded_deposits = list(
        PaymentRequest.objects.filter(
            kind=PaymentRequest.Kind.DEPOSIT,
            status=PaymentRequest.Status.FUNDED,
            room__status=WorkRoom.Status.ACTIVE,
        )
        .filter(
            # Either employer didn't confirm arrival within N hours, or deposit expired with no arrival
            room__worker_arrived_at__lte=arrival_confirm_cutoff,
            room__arrival_confirmed_at__isnull=True,
        )
        .values_list("room_id", flat=True)
        .distinct()
    )
    overdue_no_arrival_deposits = list(
        PaymentRequest.objects.filter(
            kind=PaymentRequest.Kind.DEPOSIT,
            status=PaymentRequest.Status.FUNDED,
            expires_at__isnull=False,
            expires_at__lte=now,
            room__status=WorkRoom.Status.ACTIVE,
            room__worker_arrived_at__isnull=True,
        )
        .values_list("room_id", flat=True)
        .distinct()
    )
    for rid in set(overdue_funded_deposits) | set(overdue_no_arrival_deposits):
        if Dispute.objects.filter(room_id=rid, status=Dispute.Status.OPEN).exists():
            continue
        room = WorkRoom.objects.select_related("employer").filter(pk=rid).first()
        if room is None:
            continue
        try:
            open_dispute(
                room_id=rid,
                user=room.employer,
                reason="انقضای مهلت تایید حضور / شروع کار بیعانه",
                description="مهلت تعیین‌شده برای تایید حضور یا شروع کار به پایان رسید و وجه بیعانه جهت بررسی فریز شد.",
            )
            deposit_disputed += 1
        except EscrowWorkflowError:
            pass

    return {
        "auto_released": auto_released,
        "deposit_expired": deposit_expired,
        "deposit_disputed": deposit_disputed,
    }
