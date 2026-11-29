import re

from django.core.exceptions import ValidationError

_DIGIT_TRANSLATION = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_IRAN_PHONE_RE = re.compile(r"^09\d{9}$")


def normalize_iranian_phone(raw_phone: str) -> str:
    """Normalize an Iranian mobile phone number to `09xxxxxxxxx` format."""
    if not isinstance(raw_phone, str):
        raise ValueError("شماره موبایل معتبر نیست.")

    cleaned = raw_phone.translate(_DIGIT_TRANSLATION).strip()
    cleaned = re.sub(r"[\s\-().]+", "", cleaned)

    if cleaned.startswith("+98"):
        cleaned = "0" + cleaned[3:]
    elif cleaned.startswith("0098"):
        cleaned = "0" + cleaned[4:]
    elif cleaned.startswith("98") and len(cleaned) == 12:
        cleaned = "0" + cleaned[2:]
    elif cleaned.startswith("9") and len(cleaned) == 10:
        cleaned = "0" + cleaned

    if not _IRAN_PHONE_RE.match(cleaned):
        raise ValueError("شماره موبایل باید با فرمت معتبر ایرانی (09xxxxxxxxx) باشد.")

    return cleaned


def validate_iranian_phone(value: str) -> str:
    """Django model/field validator for Iranian mobile numbers."""
    try:
        return normalize_iranian_phone(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


_NATIONAL_CODE_RE = re.compile(r"^\d{10}$")


def normalize_iranian_national_code(raw_code: str) -> str:
    """Normalize and validate a 10-digit Iranian national code (کد ملی)."""
    if not isinstance(raw_code, str):
        raise ValueError("کد ملی معتبر نیست.")

    cleaned = raw_code.translate(_DIGIT_TRANSLATION).strip()
    cleaned = re.sub(r"[\s\-]+", "", cleaned)

    if not _NATIONAL_CODE_RE.match(cleaned) or len(set(cleaned)) == 1:
        raise ValueError("کد ملی باید ۱۰ رقم معتبر باشد.")

    digits = [int(ch) for ch in cleaned]
    check = digits[9]
    total = sum(digits[i] * (10 - i) for i in range(9))
    remainder = total % 11
    expected = remainder if remainder < 2 else 11 - remainder

    if check != expected:
        raise ValueError("کد ملی واردشده نامعتبر است.")

    return cleaned


def validate_iranian_national_code(value: str) -> str:
    """Django model/field validator for Iranian national codes."""
    try:
        return normalize_iranian_national_code(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc
