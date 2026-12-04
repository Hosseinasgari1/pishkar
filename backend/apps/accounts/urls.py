from django.urls import path

from apps.accounts.views import (
    CompleteRegistrationView,
    CookieTokenRefreshView,
    LoginView,
    LogoutView,
    RegisterView,
    ResendOTPView,
    VerifyOTPView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="auth-register"),
    path("verify-otp/", VerifyOTPView.as_view(), name="auth-verify-otp"),
    path(
        "complete-registration/",
        CompleteRegistrationView.as_view(),
        name="auth-complete-registration",
    ),
    path("resend-otp/", ResendOTPView.as_view(), name="auth-resend-otp"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("token/refresh/", CookieTokenRefreshView.as_view(), name="auth-token-refresh"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
]
