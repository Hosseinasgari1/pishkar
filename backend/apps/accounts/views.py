from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import update_last_login
from django.db import IntegrityError, transaction
from django.db.models import Q
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import PhoneOTP
from apps.accounts.serializers import (
    CompleteRegistrationSerializer,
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
    create_registration_token,
    issue_otp,
    should_expose_dev_code,
    verify_otp,
    verify_registration_token,
)
from apps.common.national_registry import get_national_identity_backend
from apps.common.throttling import PhoneOTPRateThrottle
from apps.profiles.models import Profile, WorkerProfile

User = get_user_model()

GENERIC_REGISTER_CONFLICT_MSG = (
    "ثبت‌نام با این مشخصات امکان‌پذیر نیست. لطفاً اطلاعات واردشده را بررسی کنید."
)
GENERIC_RESEND_MSG = "در صورت معتبر بودن درخواست، کد تایید ارسال شد."


def build_user_payload(user: User) -> dict:
    """Serialize core authenticated user fields including profile and identity type."""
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
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "role": user.role,
        "person_type": profile.person_type,
        "national_code": profile.national_code,
        "legal_national_id": profile.legal_national_id,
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
    """Step 1: Accept Iranian mobile phone and send OTP before identity/password setup."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [PhoneOTPRateThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        phone = serializer.validated_data["phone"]

        if User.objects.filter(phone=phone).exists():
            return Response(
                {"detail": GENERIC_REGISTER_CONFLICT_MSG},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dispatch = issue_otp(
            phone=phone,
            purpose=PhoneOTP.Purpose.REGISTER,
            enforce_cooldown=False,
        )

        payload = {
            "detail": "کد تایید به شماره موبایل شما ارسال شد.",
            "phone": phone,
            "expires_in": dispatch.expires_in,
            "resend_after": dispatch.resend_after,
        }
        if should_expose_dev_code():
            payload["dev_code"] = dispatch.code

        return Response(payload, status=status.HTTP_201_CREATED)


class VerifyOTPView(APIView):
    """Step 2: Verify OTP and issue signed registration token (or activate legacy unverified user)."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = VerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        phone = serializer.validated_data["phone"]
        code = serializer.validated_data["code"]

        user = User.objects.filter(phone=phone).first()
        if user is not None and user.is_phone_verified:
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

        # Backwards compatibility for pre-existing unverified users
        if user is not None:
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

        registration_token = create_registration_token(phone)
        return Response(
            {
                "detail": "شماره موبایل تایید شد. اکنون نوع شخص، شناسه و رمز عبور خود را وارد کنید.",
                "phone": phone,
                "next_step": "complete_registration",
                "registration_token": registration_token,
            },
            status=status.HTTP_200_OK,
        )


class CompleteRegistrationView(APIView):
    """Step 3: Verify natural/legal national ID ownership & uniqueness, set password, create user."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = CompleteRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        token = serializer.validated_data["registration_token"]
        person_type = serializer.validated_data["person_type"]
        national_id = serializer.validated_data["national_id"]
        password = serializer.validated_data["password"]

        try:
            phone = verify_registration_token(token)
        except (OTPInvalidError, OTPExpiredError) as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Verify phone ownership in national registry (Shahkar / Legal registry backend)
        registry_check = get_national_identity_backend().verify_phone_ownership(
            phone=phone,
            person_type=person_type,
            national_id=national_id,
        )
        if not registry_check.verified:
            return Response(
                {
                    "detail": registry_check.detail
                    or "شماره موبایل واردشده با کد یا شناسه ملی در سامانه ملی مطابقت ندارد.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Reject duplicate phone (allow duplicate natural national_code for now)
        if User.objects.filter(phone=phone).exists():
            return Response(
                {"detail": GENERIC_REGISTER_CONFLICT_MSG},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if person_type == Profile.PersonType.LEGAL and (
            User.objects.filter(username__iexact=national_id).exists()
            or Profile.objects.filter(legal_national_id=national_id).exists()
        ):
            return Response(
                {"detail": "این شناسه ملی شرکت قبلاً در سیستم ثبت شده است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        username_candidate = national_id
        if User.objects.filter(username__iexact=username_candidate).exists():
            username_candidate = phone
            if User.objects.filter(username__iexact=username_candidate).exists():
                username_candidate = f"{national_id}_{phone}"

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    username=username_candidate,
                    phone=phone,
                    password=password,
                    is_active=True,
                    is_phone_verified=True,
                    role=None,
                )
                profile, _ = Profile.objects.get_or_create(user=user)
                profile.person_type = person_type
                if person_type == Profile.PersonType.LEGAL:
                    profile.legal_national_id = national_id
                    profile.national_code = None
                else:
                    profile.national_code = national_id
                    profile.legal_national_id = None
                profile.save()
        except IntegrityError:
            return Response(
                {"detail": GENERIC_REGISTER_CONFLICT_MSG},
                status=status.HTTP_400_BAD_REQUEST,
            )

        refresh = RefreshToken.for_user(user)
        update_last_login(None, user)

        response = Response(
            {
                "detail": "ثبت‌نام با موفقیت تکمیل شد.",
                "access": str(refresh.access_token),
                "user": build_user_payload(user),
            },
            status=status.HTTP_201_CREATED,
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
        has_pending_register_otp = PhoneOTP.objects.filter(
            phone=phone,
            purpose=PhoneOTP.Purpose.REGISTER,
        ).exists()

        # Anti-enumeration: already verified or completely unknown phones receive generic 200.
        if (user is not None and user.is_phone_verified) or (
            user is None and not has_pending_register_otp
        ):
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

        candidates = (
            User.objects.filter(
                Q(username=username) | Q(phone=username) | Q(profile__national_code=username)
            )
            .distinct()
            .order_by("id")
        )
        user = next((u for u in candidates if u.check_password(password)), None)
        if user is None:
            return Response(
                {"detail": "کد/شناسه ملی یا رمز عبور اشتباه است."},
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
