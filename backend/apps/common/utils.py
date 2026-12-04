import re

from django.core.exceptions import ValidationError

_DIGIT_TRANSLATION = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_IRAN_PHONE_RE = re.compile(r"^09\d{9}$")
_NATIONAL_CODE_RE = re.compile(r"^\d{10}$")
_LEGAL_ID_RE = re.compile(r"^\d{11}$")
_LEGAL_ID_WEIGHTS = (29, 27, 23, 19, 17, 29, 27, 23, 19, 17)


def normalize_digits(raw: str) -> str:
    """Convert Persian and Arabic digits to ASCII digits and strip outer whitespace."""
    return str(raw).translate(_DIGIT_TRANSLATION).strip()


def normalize_iranian_phone(raw_phone: str) -> str:
    """Normalize an Iranian mobile phone number to `09xxxxxxxxx` format."""
    if not isinstance(raw_phone, str):
        raise ValueError("شماره موبایل معتبر نیست.")

    cleaned = normalize_digits(raw_phone)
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


def normalize_iranian_national_code(raw_code: str) -> str:
    """Normalize and validate a 10-digit Iranian national code (کد ملی)."""
    if not isinstance(raw_code, str):
        raise ValueError("کد ملی معتبر نیست.")

    cleaned = normalize_digits(raw_code)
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


def normalize_iranian_legal_id(raw_id: str) -> str:
    """Normalize and validate an 11-digit Iranian legal entity national ID (شناسه ملی شرکت)."""
    if not isinstance(raw_id, str):
        raise ValueError("شناسه ملی شرکت معتبر نیست.")

    cleaned = normalize_digits(raw_id)
    cleaned = re.sub(r"[\s\-]+", "", cleaned)

    if not _LEGAL_ID_RE.match(cleaned) or len(set(cleaned)) == 1:
        raise ValueError("شناسه ملی شرکت باید ۱۱ رقم معتبر باشد.")

    digits = [int(ch) for ch in cleaned]
    dec = digits[9] + 2
    total = sum((digits[i] + dec) * _LEGAL_ID_WEIGHTS[i] for i in range(10))
    remainder = total % 11
    expected = 0 if remainder == 10 else remainder

    if digits[10] != expected:
        raise ValueError("شناسه ملی شرکت واردشده نامعتبر است.")

    return cleaned


def validate_iranian_legal_id(value: str) -> str:
    """Django model/field validator for Iranian legal entity national IDs."""
    try:
        return normalize_iranian_legal_id(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc
