import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.common.utils import (
    normalize_digits,
    normalize_iranian_legal_id,
    normalize_iranian_national_code,
    normalize_iranian_phone,
)
from apps.profiles.models import Profile

User = get_user_model()


def normalize_otp_code(raw_code: str) -> str:
    cleaned = normalize_digits(raw_code)
    if not re.fullmatch(r"\d{6}", cleaned):
        raise serializers.ValidationError("کد تایید باید ۶ رقم باشد.")
    return cleaned


class RegisterSerializer(serializers.Serializer):
    phone = serializers.CharField()

    def validate_phone(self, value: str) -> str:
        try:
            return normalize_iranian_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc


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


class CompleteRegistrationSerializer(serializers.Serializer):
    registration_token = serializers.CharField()
    person_type = serializers.ChoiceField(choices=Profile.PersonType.choices)
    national_id = serializers.CharField()
    password = serializers.CharField(write_only=True, min_length=8)

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs):
        person_type = attrs["person_type"]
        raw_id = attrs["national_id"]
        try:
            if person_type == Profile.PersonType.LEGAL:
                attrs["national_id"] = normalize_iranian_legal_id(raw_id)
            else:
                attrs["national_id"] = normalize_iranian_national_code(raw_id)
        except ValueError as exc:
            raise serializers.ValidationError({"national_id": str(exc)}) from exc
        return attrs


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate_username(self, value: str) -> str:
        return normalize_digits(value)
