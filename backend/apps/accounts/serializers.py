import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.common.utils import normalize_iranian_phone

User = get_user_model()
_DIGIT_TRANSLATION = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def normalize_otp_code(raw_code: str) -> str:
    cleaned = str(raw_code).translate(_DIGIT_TRANSLATION).strip()
    if not re.fullmatch(r"\d{6}", cleaned):
        raise serializers.ValidationError("کد تایید باید ۶ رقم باشد.")
    return cleaned


class RegisterSerializer(serializers.Serializer):
    username = serializers.CharField(min_length=3, max_length=150)
    password = serializers.CharField(write_only=True, min_length=8)
    phone = serializers.CharField()

    def validate_username(self, value: str) -> str:
        cleaned = value.strip()
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", cleaned):
            raise serializers.ValidationError(
                "نام کاربری فقط می‌تواند شامل حروف انگلیسی، اعداد، خط تیره، نقطه و زیرخط باشد."
            )
        return cleaned

    def validate_phone(self, value: str) -> str:
        try:
            return normalize_iranian_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value


class VerifyOTPSerializer(serializers.Serializer):
    phone = serializers.CharField()
    code = serializers.CharField()

    def validate_phone(self, value: str) -> str:
        try:
            return normalize_iranian_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_code(self, value: str) -> str:
        return normalize_otp_code(value)


class ResendOTPSerializer(serializers.Serializer):
    phone = serializers.CharField()

    def validate_phone(self, value: str) -> str:
        try:
            return normalize_iranian_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate_username(self, value: str) -> str:
        return value.strip()
