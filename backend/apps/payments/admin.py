from django.contrib import admin, messages

from apps.payments.models import (
    Dispute,
    GatewayPayment,
    PaymentRequest,
    Transaction,
    Wallet,
    WithdrawRequest,
)
from apps.payments.services.escrow import (
    EscrowWorkflowError,
    approve_withdraw_request,
    mark_withdraw_paid,
    reject_withdraw_request,
    resolve_dispute,
)


@admin.register(Wallet)
class WalletAdmin(admin.ModelAdmin):
    list_display = ("id", "owner_type", "user", "room", "balance", "currency", "updated_at")
    list_filter = ("owner_type", "currency")
    search_fields = ("user__username", "room__id")
    readonly_fields = ("balance", "created_at", "updated_at")


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "wallet",
        "type",
        "amount",
        "balance_after",
        "status",
        "related_room",
        "created_at",
    )
    list_filter = ("type", "status")
    search_fields = ("idempotency_key", "wallet__user__username")
    readonly_fields = [f.name for f in Transaction._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(GatewayPayment)
class GatewayPaymentAdmin(admin.ModelAdmin):
    list_display = ("id", "authority", "user", "amount", "gateway_name", "status", "ref_id", "created_at")
    list_filter = ("status", "gateway_name")
    search_fields = ("authority", "ref_id", "user__username")


@admin.register(PaymentRequest)
class PaymentRequestAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "room",
        "kind",
        "amount",
        "funded_amount",
        "status",
        "accepted_by_employer",
        "funded_at",
        "released_at",
    )
    list_filter = ("kind", "status", "accepted_by_employer")


@admin.register(WithdrawRequest)
class WithdrawRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "amount", "iban_masked", "status", "processed_at", "created_at")
    list_filter = ("status",)
    search_fields = ("user__username", "iban_masked")
    readonly_fields = ("iban_masked", "iban_encrypted", "processed_at", "created_at", "updated_at")
    actions = ["action_approve", "action_reject", "action_mark_paid"]

    @admin.action(description="تایید درخواست برداشت")
    def action_approve(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                approve_withdraw_request(withdraw_id=obj.id)
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.WARNING)
        if done:
            self.message_user(request, f"{done} درخواست تایید شد.", level=messages.SUCCESS)

    @admin.action(description="رد درخواست برداشت")
    def action_reject(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                reject_withdraw_request(withdraw_id=obj.id)
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.WARNING)
        if done:
            self.message_user(request, f"{done} درخواست رد شد.", level=messages.SUCCESS)

    @admin.action(description="ثبت پرداخت و کسر از کیف پول (Withdraw)")
    def action_mark_paid(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                mark_withdraw_paid(withdraw_id=obj.id)
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.ERROR)
        if done:
            self.message_user(
                request,
                f"{done} درخواست پرداخت و تراکنش برداشت ثبت شد.",
                level=messages.SUCCESS,
            )


@admin.register(Dispute)
class DisputeAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "room",
        "opened_by",
        "reason",
        "status",
        "resolution_worker_amount",
        "resolved_at",
        "created_at",
    )
    list_filter = ("status",)
    search_fields = ("reason", "description", "room__id")
    actions = ["action_release_to_worker", "action_refund_to_employer", "action_split_equal"]

    @admin.action(description="حل اختلاف: آزادسازی کامل به نفع نیروی کار")
    def action_release_to_worker(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                resolve_dispute(
                    dispute_id=obj.id,
                    resolution=Dispute.Status.RELEASE_TO_WORKER,
                    note="تصمیم ادمین: آزادسازی کامل به نیروی کار",
                )
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.WARNING)
        if done:
            self.message_user(request, f"{done} اختلاف به نفع نیروی کار حل شد.", level=messages.SUCCESS)

    @admin.action(description="حل اختلاف: بازگشت کامل به نفع کارفرما")
    def action_refund_to_employer(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                resolve_dispute(
                    dispute_id=obj.id,
                    resolution=Dispute.Status.REFUND_TO_EMPLOYER,
                    note="تصمیم ادمین: بازگشت کامل به کارفرما",
                )
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.WARNING)
        if done:
            self.message_user(request, f"{done} اختلاف به نفع کارفرما حل شد.", level=messages.SUCCESS)

    @admin.action(description="حل اختلاف: تقسیم ۵۰/۵۰ بین طرفین")
    def action_split_equal(self, request, queryset):
        done = 0
        for obj in queryset:
            try:
                held = obj.room.wallet.balance if hasattr(obj.room, "wallet") else 0
                resolve_dispute(
                    dispute_id=obj.id,
                    resolution=Dispute.Status.SPLIT,
                    worker_amount=held // 2,
                    note="تصمیم ادمین: تقسیم مساوی وجه امانی",
                )
                done += 1
            except EscrowWorkflowError as exc:
                self.message_user(request, f"#{obj.id}: {exc}", level=messages.WARNING)
        if done:
            self.message_user(request, f"{done} اختلاف به‌صورت مساوی تقسیم شد.", level=messages.SUCCESS)
