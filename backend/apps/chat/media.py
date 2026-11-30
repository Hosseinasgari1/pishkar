from dataclasses import dataclass
import os
import re

from rest_framework.exceptions import ValidationError

from apps.jobs.media import (
    MAX_IMAGE_SIZE_BYTES,
    _detect_image_extension,
    _read_magic_header,
)

MAX_CHAT_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

_OOXML_TYPES = {
    ".docx": ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ".xlsx": ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ".pptx": ("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
    ".zip": ("zip", "application/zip"),
}

_OLE2_TYPES = {
    ".doc": ("doc", "application/msword"),
    ".xls": ("xls", "application/vnd.ms-excel"),
    ".ppt": ("ppt", "application/vnd.ms-powerpoint"),
}

_IMAGE_MIME = {
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}

_DANGEROUS_EXTENSIONS = {
    ".exe",
    ".dll",
    ".bat",
    ".cmd",
    ".sh",
    ".ps1",
    ".js",
    ".mjs",
    ".html",
    ".htm",
    ".svg",
    ".php",
    ".py",
    ".msi",
}


@dataclass(frozen=True)
class ValidatedChatAttachment:
    kind: str  # "image" | "file"
    extension: str
    size: int
    mime_type: str
    display_name: str


def sanitize_display_filename(raw_name: str, fallback_ext: str) -> str:
    base = os.path.basename((raw_name or "").replace("\\", "/")).strip()
    base = re.sub(r"[\x00-\x1f\x7f]+", "", base)
    if not base:
        return f"attachment.{fallback_ext}"
    return base[:200]


def _detect_file_type(header: bytes, uploaded_file, orig_ext: str) -> tuple[str, str] | None:
    if orig_ext in _DANGEROUS_EXTENSIONS:
        return None

    if header.startswith(b"%PDF-"):
        return ("pdf", "application/pdf")

    if header.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        if orig_ext in _OOXML_TYPES:
            return _OOXML_TYPES[orig_ext]
        return ("zip", "application/zip")

    if header.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") and orig_ext in _OLE2_TYPES:
        return _OLE2_TYPES[orig_ext]

    if header.startswith(b"Rar!\x1a\x07"):
        return ("rar", "application/vnd.rar")

    if header.startswith(b"7z\xbc\xaf\x27\x1c"):
        return ("7z", "application/x-7z-compressed")

    if orig_ext in {".txt", ".csv"}:
        pos = uploaded_file.tell() if hasattr(uploaded_file, "tell") else 0
        try:
            uploaded_file.seek(0)
            sample = uploaded_file.read(65536)
            if b"\x00" in sample:
                return None
            sample.decode("utf-8")
            mime = "text/csv" if orig_ext == ".csv" else "text/plain"
            return (orig_ext.lstrip("."), mime)
        except UnicodeDecodeError:
            return None
        finally:
            uploaded_file.seek(pos)

    return None


def validate_chat_attachment(uploaded_file) -> ValidatedChatAttachment:
    """Validate chat image (<=5MB) or document/archive file (<=10MB) via magic bytes."""
    size = int(getattr(uploaded_file, "size", 0) or 0)
    if size <= 0:
        raise ValidationError({"file": "فایل ارسال‌شده خالی است."})

    raw_name = getattr(uploaded_file, "name", "") or ""
    orig_ext = os.path.splitext(raw_name)[1].lower()
    header = _read_magic_header(uploaded_file, 64)

    image_ext = _detect_image_extension(header, uploaded_file)
    if image_ext:
        if size > MAX_IMAGE_SIZE_BYTES:
            raise ValidationError({"file": "حجم تصویر نباید بیشتر از ۵ مگابایت باشد."})
        return ValidatedChatAttachment(
            kind="image",
            extension=image_ext,
            size=size,
            mime_type=_IMAGE_MIME[image_ext],
            display_name=sanitize_display_filename(raw_name, image_ext),
        )

    detected_file = _detect_file_type(header, uploaded_file, orig_ext)
    if detected_file:
        ext, mime = detected_file
        if size > MAX_CHAT_FILE_SIZE_BYTES:
            raise ValidationError({"file": "حجم فایل نباید بیشتر از ۱۰ مگابایت باشد."})
        return ValidatedChatAttachment(
            kind="file",
            extension=ext,
            size=size,
            mime_type=mime,
            display_name=sanitize_display_filename(raw_name, ext),
        )

    raise ValidationError(
        {
            "file": "فرمت فایل پشتیبانی نمی‌شود. تصاویر (jpeg/png/webp تا ۵ مگابایت) و فایل‌های مجاز (pdf، zip، docx، xlsx، rar، txt تا ۱۰ مگابایت) مجاز هستند."
        }
    )
