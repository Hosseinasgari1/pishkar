from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import update_last_login
from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import PhoneOTP
from apps.accounts.serializers import (
    LoginSerializer,
    RegisterSerializer,
    ResendOTPSerializer,
    VerifyOTPSerializer,
)
from apps.accounts.services import (
    OTPCooldownError,
    OTPExpiredError,
    OTPInvalidError,
    OTPMaxAttemptsError,
    issue_otp,
    should_expose_dev_code,
    verify_otp,
)
from apps.common.throttling import PhoneOTPRateThrottle
from apps.profiles.models import Profile, WorkerProfile

User = get_user_model()

GENERIC_REGISTER_CONFLICT_MSG = (
    "ثبت‌نام با این مشخصات امکان‌پذیر نیست. لطفاً اطلاعات واردشده را بررسی کنید."
)
GENERIC_RESEND_MSG = "در صورت معتبر بودن درخواست، کد تایید ارسال شد."


def build_user_payload(user: User) -> dict:
    """Serialize core authenticated user fields including profile and worker readiness."""
    profile, _ = Profile.objects.get_or_create(user=user)
    worker_profile = WorkerProfile.objects.filter(user=user).first()
    worker_completed = bool(
        worker_profile
        and worker_profile.work_modes
        and worker_profile.skills.exists()
    )
    return {
        "id": user.id,
        "username": user.username,
        "phone": user.phone,
        "is_phone_verified": user.is_phone_verified,
        "role": user.role,
        "profile_completed": profile.is_completed,
        "worker_profile_completed": worker_completed,
    }


def set_refresh_cookie(response: Response, refresh_token: str) -> None:
    max_age = int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds())
    response.set_cookie(
        key=settings.JWT_REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=settings.JWT_REFRESH_COOKIE_SECURE,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
        path=settings.JWT_REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.JWT_REFRESH_COOKIE_NAME,
        path=settings.JWT_REFRESH_COOKIE_PATH,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
    )


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [PhoneOTPRateThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        username = serializer.validated_data["username"]
        password = serializer.validated_data["password"]
        phone = serializer.validated_data["phone"]

        # Unified anti-enumeration error if either username or phone already exists.
        if (
            User.objects.filter(username__iexact=username).exists()
            or User.objects.filter(phone=phone).exists()
        ):
            return Response(
                {"detail": GENERIC_REGISTER_CONFLICT_MSG},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    username=username,
                    phone=phone,
                    password=password,
                    is_active=False,
                    is_phone_verified=False,
                    role=None,
                )
        except IntegrityError:
            return Response(
                {"detail": GENERIC_REGISTER_CONFLICT_MSG},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dispatch = issue_otp(
            phone=user.phone,
            purpose=PhoneOTP.Purpose.REGISTER,
            enforce_cooldown=False,
        )

        payload = {
            "detail": "حساب کاربری ایجاد شد. کد تایید به شماره موبایل شما ارسال شد.",
            "phone": user.phone,
            "expires_in": dispatch.expires_in,
            "resend_after": dispatch.resend_after,
        }
        if should_expose_dev_code():
            payload["dev_code"] = dispatch.code

        return Response(payload, status=status.HTTP_201_CREATED)


class VerifyOTPView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = VerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        phone = serializer.validated_data["phone"]
        code = serializer.validated_data["code"]

        user = User.objects.filter(phone=phone).first()
        if user is None or user.is_phone_verified:
            return Response(
                {"detail": "کد تایید نامعتبر یا منقضی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            verify_otp(phone=phone, code=code, purpose=PhoneOTP.Purpose.REGISTER)
        except OTPMaxAttemptsError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        except (OTPInvalidError, OTPExpiredError) as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.is_active = True
        user.is_phone_verified = True
        user.save(update_fields=["is_active", "is_phone_verified"])

        refresh = RefreshToken.for_user(user)
        update_last_login(None, user)

        response = Response(
            {
                "detail": "شماره موبایل با موفقیت تایید شد.",
                "access": str(refresh.access_token),
                "user": build_user_payload(user),
            },
            status=status.HTTP_200_OK,
        )
        set_refresh_cookie(response, str(refresh))
        return response


class ResendOTPView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [PhoneOTPRateThrottle]

    def post(self, request):
        serializer = ResendOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        phone = serializer.validated_data["phone"]
        user = User.objects.filter(phone=phone).first()

        # Anti-enumeration: non-existent or already verified phones receive generic 200.
        if user is None or user.is_phone_verified:
            return Response(
                {
                    "detail": GENERIC_RESEND_MSG,
                    "expires_in": int(settings.OTP_TTL_SECONDS),
                    "resend_after": int(settings.OTP_RESEND_COOLDOWN_SECONDS),
                },
                status=status.HTTP_200_OK,
            )

        try:
            dispatch = issue_otp(
                phone=phone,
                purpose=PhoneOTP.Purpose.REGISTER,
                enforce_cooldown=True,
            )
        except OTPCooldownError as exc:
            return Response(
                {"detail": str(exc), "retry_after": exc.retry_after},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        payload = {
            "detail": GENERIC_RESEND_MSG,
            "expires_in": dispatch.expires_in,
            "resend_after": dispatch.resend_after,
        }
        if should_expose_dev_code():
            payload["dev_code"] = dispatch.code

        return Response(payload, status=status.HTTP_200_OK)


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        username = serializer.validated_data["username"]
        password = serializer.validated_data["password"]

        user = User.objects.filter(username=username).first()
        if user is None or not user.check_password(password):
            return Response(
                {"detail": "نام کاربری یا رمز عبور اشتباه است."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not user.is_phone_verified:
            return Response(
                {
                    "detail": "شماره موبایل شما هنوز تایید نشده است.",
                    "code": "phone_not_verified",
                    "phone": user.phone,
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        if not user.is_active:
            return Response(
                {"detail": "حساب کاربری غیرفعال است."},
                status=status.HTTP_403_FORBIDDEN,
            )

        refresh = RefreshToken.for_user(user)
        update_last_login(None, user)

        response = Response(
            {
                "access": str(refresh.access_token),
                "user": build_user_payload(user),
            },
            status=status.HTTP_200_OK,
        )
        set_refresh_cookie(response, str(refresh))
        return response


class CookieTokenRefreshView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        raw_refresh = request.COOKIES.get(settings.JWT_REFRESH_COOKIE_NAME) or request.data.get(
            "refresh"
        )
        if not raw_refresh:
            return Response(
                {"detail": "توکن بازیابی یافت نشد."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        serializer = TokenRefreshSerializer(data={"refresh": raw_refresh})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError:
            response = Response(
                {"detail": "نشست کاربری منقضی شده است. لطفاً دوباره وارد شوید."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
            clear_refresh_cookie(response)
            return response

        data = serializer.validated_data
        response = Response({"access": data["access"]}, status=status.HTTP_200_OK)
        if "refresh" in data:
            set_refresh_cookie(response, data["refresh"])
        return response


class LogoutView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        raw_refresh = request.COOKIES.get(settings.JWT_REFRESH_COOKIE_NAME) or request.data.get(
            "refresh"
        )
        if raw_refresh:
            try:
                token = RefreshToken(raw_refresh)
                token.blacklist()
            except TokenError:
                pass

        response = Response({"detail": "با موفقیت خارج شدید."}, status=status.HTTP_200_OK)
        clear_refresh_cookie(response)
        return response
