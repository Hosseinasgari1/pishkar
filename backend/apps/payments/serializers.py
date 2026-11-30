from rest_framework import serializers

from apps.payments.models import (
    Dispute,
    GatewayPayment,
    PaymentRequest,
    Transaction,
    WithdrawRequest,
)


def parse_strict_int(value, field_label: str = "مبلغ") -> int:
    if isinstance(value, bool) or isinstance(value, float):
        raise serializers.ValidationError(f"{field_label} باید عدد صحیح (بدون اعشار) باشد.")
    if isinstance(value, int):
        return value
    raw = str(value).strip()
    if not raw or not raw.lstrip("-").isdigit():
        raise serializers.ValidationError(f"{field_label} باید عدد صحیح معتبر باشد.")
    return int(raw)


class TransactionSerializer(serializers.ModelSerializer):
    type_label = serializers.CharField(source="get_type_display", read_only=True)
    related_room_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Transaction
        fields = (
            "id",
            "amount",
            "type",
            "type_label",
            "status",
            "balance_after",
            "related_room_id",
            "related_request_id",
            "meta",
            "created_at",
        )


class PaymentRequestSerializer(serializers.ModelSerializer):
    room_id = serializers.IntegerField(read_only=True)
    requested_by_id = serializers.IntegerField(source="requested_by.id", read_only=True)
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = PaymentRequest
        fields = (
            "id",
            "room_id",
            "kind",
            "kind_label",
            "amount",
            "funded_amount",
            "requested_by_id",
            "status",
            "status_label",
            "accepted_by_employer",
            "funded_at",
            "released_at",
            "expires_at",
            "created_at",
        )


class WithdrawRequestSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = WithdrawRequest
        fields = (
            "id",
            "amount",
            "iban_masked",
            "status",
            "status_label",
            "admin_note",
            "processed_at",
            "created_at",
        )


class DisputeSerializer(serializers.ModelSerializer):
    room_id = serializers.IntegerField(read_only=True)
    opened_by_id = serializers.IntegerField(source="opened_by.id", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Dispute
        fields = (
            "id",
            "room_id",
            "opened_by_id",
            "reason",
            "description",
            "status",
            "status_label",
            "resolution_worker_amount",
            "resolution_note",
            "resolved_at",
            "created_at",
        )


class GatewaySessionSerializer(serializers.ModelSerializer):
    redirect_room_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = GatewayPayment
        fields = (
            "authority",
            "amount",
            "gateway_name",
            "status",
            "ref_id",
            "redirect_room_id",
            "created_at",
        )
