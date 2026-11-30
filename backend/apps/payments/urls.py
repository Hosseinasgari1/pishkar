from django.urls import path

from apps.payments.views import (
    FakeGatewaySessionView,
    PaymentCallbackView,
    PaymentRequestAcceptView,
    PaymentRequestFundView,
    RoomArrivedView,
    RoomCancelView,
    RoomConfirmArrivalView,
    RoomDisputeCreateView,
    RoomMarkDoneView,
    RoomPaymentRequestCreateView,
    RoomReleaseView,
    RoomWalletStatusView,
    WalletOverviewView,
    WalletTopupView,
    WithdrawalListCreateView,
)

urlpatterns = [
    path("wallet/", WalletOverviewView.as_view(), name="wallet-overview"),
    path("wallet/topup/", WalletTopupView.as_view(), name="wallet-topup"),
    path("payments/callback/", PaymentCallbackView.as_view(), name="payment-callback"),
    path(
        "payments/fake/<str:authority>/",
        FakeGatewaySessionView.as_view(),
        name="fake-gateway-session",
    ),
    path(
        "rooms/<int:pk>/payment-requests/",
        RoomPaymentRequestCreateView.as_view(),
        name="room-payment-request-create",
    ),
    path(
        "payment-requests/<int:pk>/accept/",
        PaymentRequestAcceptView.as_view(),
        name="payment-request-accept",
    ),
    path(
        "payment-requests/<int:pk>/fund/",
        PaymentRequestFundView.as_view(),
        name="payment-request-fund",
    ),
    path("rooms/<int:pk>/arrived/", RoomArrivedView.as_view(), name="room-arrived"),
    path(
        "rooms/<int:pk>/confirm-arrival/",
        RoomConfirmArrivalView.as_view(),
        name="room-confirm-arrival",
    ),
    path("rooms/<int:pk>/mark-done/", RoomMarkDoneView.as_view(), name="room-mark-done"),
    path("rooms/<int:pk>/release/", RoomReleaseView.as_view(), name="room-release"),
    path("rooms/<int:pk>/cancel/", RoomCancelView.as_view(), name="room-cancel"),
    path("rooms/<int:pk>/disputes/", RoomDisputeCreateView.as_view(), name="room-dispute-create"),
    path("rooms/<int:pk>/wallet/", RoomWalletStatusView.as_view(), name="room-wallet-status"),
    path("withdrawals/", WithdrawalListCreateView.as_view(), name="withdrawals-list-create"),
]
