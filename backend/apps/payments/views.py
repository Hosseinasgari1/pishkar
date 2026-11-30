from django.conf import settings
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from apps.chat.models import WorkRoom
from apps.jobs.permissions import IsVerifiedProfileUser
from apps.payments.gateways import GatewayError, GatewayTamperedError
from apps.payments.models import (
    Dispute,
    GatewayPayment,
    PaymentRequest,
    Transaction,
    WithdrawRequest,
)
from apps.payments.serializers import (
    DisputeSerializer,
    GatewaySessionSerializer,
    PaymentRequestSerializer,
    TransactionSerializer,
    WithdrawRequestSerializer,
    parse_strict_int,
)
from apps.payments.services.escrow import (
    EscrowPermissionError,
    EscrowWorkflowError,
    accept_payment_request,
    cancel_room,
    complete_gateway_callback,
    confirm_worker_arrival,
    create_withdraw_request,
    fund_payment_request,
    mark_room_done,
    mark_worker_arrived,
    open_dispute,
    release_final_payment,
    request_payment,
    start_wallet_topup,
)
from apps.payments.services.ledger import (
    InsufficientFundsError,
    get_or_create_room_wallet,
    get_or_create_user_wallet,
)


class PaymentOpsRateThrottle(UserRateThrottle):
    scope = "payment_ops"


def _require_idempotency_key(request) -> str:
    key = (request.headers.get("Idempotency-Key") or "").strip()
    if not key:
        raise ValidationError({"detail": "هدر Idempotency-Key برای این عملیات الزامی است."})
    return key


def _get_room_for_member(room_id: int, user) -> tuple[WorkRoom | None, Response | None]:
    room = WorkRoom.objects.filter(pk=room_id).first()
    if room is None:
        return None, Response({"detail": "اتاق کار یافت نشد."}, status=status.HTTP_404_NOT_FOUND)
    if user.id not in {room.employer_id, room.worker_id}:
        return None, Response(
            {"detail": "شما عضو این اتاق کار نیستید."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return room, None


class WalletOverviewView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request):
        wallet = get_or_create_user_wallet(request.user)
        try:
            page = max(1, int(request.query_params.get("page", "1")))
        except ValueError:
            page = 1
        try:
            page_size = max(1, min(50, int(request.query_params.get("page_size", "20"))))
        except ValueError:
            page_size = 20

        qs = Transaction.objects.filter(wallet=wallet).order_by("-id")
        total_count = qs.count()
        offset = (page - 1) * page_size
        items = list(qs[offset : offset + page_size])
        has_next = offset + len(items) < total_count

        return Response(
            {
                "balance": wallet.balance,
                "currency": wallet.currency,
                "platform_fee_percent": int(getattr(settings, "PLATFORM_FEE_PERCENT", 0)),
                "min_withdraw_amount": int(getattr(settings, "MIN_WITHDRAW_AMOUNT", 50000)),
                "fake_gateway_enabled": bool(
                    getattr(settings, "DEBUG", False)
                    or getattr(settings, "FAKE_GATEWAY_ENABLED", False)
                ),
                "transactions": TransactionSerializer(items, many=True).data,
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_count": total_count,
                    "has_next": has_next,
                    "has_prev": page > 1,
                },
            },
            status=status.HTTP_200_OK,
        )


class WalletTopupView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request):
        idempotency_key = _require_idempotency_key(request)
        try:
            amount = parse_strict_int(request.data.get("amount"), "مبلغ شارژ")
        except ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)

        raw_room_id = request.data.get("redirect_room_id")
        redirect_room_id = None
        if raw_room_id is not None and str(raw_room_id).strip() != "":
            redirect_room_id = parse_strict_int(raw_room_id, "شناسه اتاق")

        try:
            order, gateway_url = start_wallet_topup(
                user=request.user,
                amount=amount,
                idempotency_key=idempotency_key,
                redirect_room_id=redirect_room_id,
            )
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except (EscrowWorkflowError, GatewayError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "authority": order.authority,
                "amount": order.amount,
                "gateway_url": gateway_url,
                "status": order.status,
            },
            status=status.HTTP_201_CREATED,
        )


class FakeGatewaySessionView(APIView):
    """Fetch fake gateway checkout summary (only active in DEBUG or FAKE_GATEWAY_ENABLED)."""

    permission_classes = [AllowAny]

    def get(self, request, authority: str):
        if not (getattr(settings, "DEBUG", False) or getattr(settings, "FAKE_GATEWAY_ENABLED", False)):
            return Response({"detail": "درگاه تستی غیرفعال است."}, status=status.HTTP_404_NOT_FOUND)

        order = get_object_or_404(GatewayPayment, authority=authority)
        return Response(GatewaySessionSerializer(order).data, status=status.HTTP_200_OK)


class PaymentCallbackView(APIView):
    permission_classes = [AllowAny]

    def _handle(self, params: dict):
        authority = str(params.get("authority") or params.get("Authority") or "").strip()
        try:
            order = complete_gateway_callback(authority=authority, params=params)
        except GatewayTamperedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except (EscrowWorkflowError, GatewayError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        wallet = get_or_create_user_wallet(order.user)
        return Response(
            {
                "authority": order.authority,
                "status": order.status,
                "amount": order.amount,
                "ref_id": order.ref_id,
                "redirect_room_id": order.redirect_room_id,
                "wallet_balance": wallet.balance,
                "success": order.status == GatewayPayment.Status.VERIFIED,
            },
            status=status.HTTP_200_OK,
        )

    def get(self, request):
        return self._handle(request.query_params.dict())

    def post(self, request):
        return self._handle(dict(request.data))


class RoomPaymentRequestCreateView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err

        kind = str(request.data.get("kind") or "").strip()
        amount = parse_strict_int(request.data.get("amount"), "مبلغ")

        try:
            pr = request_payment(room_id=pk, worker=request.user, kind=kind, amount=amount)
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(PaymentRequestSerializer(pr).data, status=status.HTTP_201_CREATED)


class PaymentRequestAcceptView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        try:
            pr = accept_payment_request(pr_id=pk, employer=request.user)
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentRequestSerializer(pr).data, status=status.HTTP_200_OK)


class PaymentRequestFundView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        idempotency_key = _require_idempotency_key(request)
        try:
            pr = fund_payment_request(
                pr_id=pk,
                employer=request.user,
                idempotency_key=idempotency_key,
            )
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except (InsufficientFundsError, EscrowWorkflowError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentRequestSerializer(pr).data, status=status.HTTP_200_OK)


class RoomArrivedView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        try:
            room = mark_worker_arrived(room_id=pk, worker=request.user)
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"room_id": room.id, "worker_arrived_at": room.worker_arrived_at},
            status=status.HTTP_200_OK,
        )


class RoomConfirmArrivalView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        idempotency_key = _require_idempotency_key(request)
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        try:
            room = confirm_worker_arrival(
                room_id=pk,
                employer=request.user,
                idempotency_key=idempotency_key,
            )
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"room_id": room.id, "arrival_confirmed_at": room.arrival_confirmed_at},
            status=status.HTTP_200_OK,
        )


class RoomMarkDoneView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        try:
            room = mark_room_done(room_id=pk, worker=request.user)
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"room_id": room.id, "worker_marked_done_at": room.worker_marked_done_at},
            status=status.HTTP_200_OK,
        )


class RoomReleaseView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        idempotency_key = _require_idempotency_key(request)
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        try:
            room = release_final_payment(
                room_id=pk,
                employer=request.user,
                idempotency_key=idempotency_key,
            )
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"room_id": room.id, "status": room.status, "completed_at": room.completed_at},
            status=status.HTTP_200_OK,
        )


class RoomCancelView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        idempotency_key = _require_idempotency_key(request)
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        try:
            room = cancel_room(room_id=pk, user=request.user, idempotency_key=idempotency_key)
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"room_id": room.id, "status": room.status, "cancelled_at": room.cancelled_at},
            status=status.HTTP_200_OK,
        )


class RoomDisputeCreateView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def post(self, request, pk: int):
        _, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        reason = str(request.data.get("reason") or "")
        description = str(request.data.get("description") or "")
        try:
            dispute = open_dispute(
                room_id=pk,
                user=request.user,
                reason=reason,
                description=description,
            )
        except EscrowPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EscrowWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DisputeSerializer(dispute).data, status=status.HTTP_201_CREATED)


class RoomWalletStatusView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None

        room_wallet = get_or_create_room_wallet(room)
        my_wallet = get_or_create_user_wallet(request.user)
        payment_requests = list(PaymentRequest.objects.filter(room=room).order_by("-id"))
        disputes = list(Dispute.objects.filter(room=room).order_by("-id"))
        txs = list(Transaction.objects.filter(related_room=room, wallet=room_wallet).order_by("-id"))

        return Response(
            {
                "room_id": room.id,
                "room_status": room.status,
                "my_role": "employer" if room.employer_id == request.user.id else "worker",
                "currency": room_wallet.currency,
                "escrow_balance": room_wallet.balance,
                "my_wallet_balance": my_wallet.balance,
                "platform_fee_percent": int(getattr(settings, "PLATFORM_FEE_PERCENT", 0)),
                "deposit_requested_amount": room.deposit_requested_amount,
                "agreed_amount": room.agreed_amount,
                "worker_arrived_at": room.worker_arrived_at,
                "arrival_confirmed_at": room.arrival_confirmed_at,
                "worker_marked_done_at": room.worker_marked_done_at,
                "completed_at": room.completed_at,
                "cancelled_at": room.cancelled_at,
                "has_open_dispute": any(d.status == Dispute.Status.OPEN for d in disputes),
                "payment_requests": PaymentRequestSerializer(payment_requests, many=True).data,
                "disputes": DisputeSerializer(disputes, many=True).data,
                "transactions": TransactionSerializer(txs, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class WithdrawalListCreateView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    throttle_classes = [PaymentOpsRateThrottle]

    def get(self, request):
        items = WithdrawRequest.objects.filter(user=request.user).order_by("-id")
        return Response(WithdrawRequestSerializer(items, many=True).data, status=status.HTTP_200_OK)

    def post(self, request):
        amount = parse_strict_int(request.data.get("amount"), "مبلغ برداشت")
        iban = str(request.data.get("iban") or "")
        try:
            req = create_withdraw_request(user=request.user, amount=amount, raw_iban=iban)
        except (InsufficientFundsError, EscrowWorkflowError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(WithdrawRequestSerializer(req).data, status=status.HTTP_201_CREATED)
