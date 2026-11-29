from dataclasses import dataclass
from io import BytesIO
import uuid

from PIL import Image, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

MAX_IMAGES_PER_REQUEST = 5
MAX_VIDEOS_PER_REQUEST = 1
MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB

ALLOWED_IMAGE_FORMATS = {"jpeg": "jpg", "png": "png", "webp": "webp"}


@dataclass(frozen=True)
class ValidatedMediaFile:
    kind: str
    extension: str
    size: int


def generate_media_uuid_path(kind: str, extension: str) -> str:
    return f"jobs/media/{kind}/{uuid.uuid4().hex}.{extension}"


def _read_magic_header(uploaded_file, num_bytes: int = 64) -> bytes:
    pos = uploaded_file.tell() if hasattr(uploaded_file, "tell") else 0
    uploaded_file.seek(0)
    header = uploaded_file.read(num_bytes)
    uploaded_file.seek(pos)
    return header


def _detect_image_extension(header: bytes, uploaded_file) -> str | None:
    ext: str | None = None
    if header.startswith(b"\xff\xd8\xff"):
        ext = "jpg"
    elif header.startswith(b"\x89PNG\r\n\x1a\n"):
        ext = "png"
    elif len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        ext = "webp"

    if ext is None:
        return None

    # Verify structural integrity via Pillow so disguised binaries are rejected.
    pos = uploaded_file.tell() if hasattr(uploaded_file, "tell") else 0
    try:
        uploaded_file.seek(0)
        raw = uploaded_file.read()
        with Image.open(BytesIO(raw)) as img:
            img.verify()
            pil_format = (img.format or "").lower()
        if pil_format not in ALLOWED_IMAGE_FORMATS:
            return None
        return ALLOWED_IMAGE_FORMATS[pil_format]
    except (UnidentifiedImageError, OSError, ValueError):
        return None
    finally:
        uploaded_file.seek(pos)


def _detect_video_extension(header: bytes) -> str | None:
    # MP4 ISO Base Media File Format: size (4 bytes) + 'ftyp' (4 bytes) + brand
    if len(header) >= 12 and header[4:8] == b"ftyp":
        brand = header[8:12]
        if brand != b"qt  ":
            return "mp4"

    # WebM: EBML header (0x1A45DFA3) containing 'webm' DocType in initial header bytes
    if header.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in header[:64].lower():
        return "webm"

    return None


def validate_uploaded_media(uploaded_file, requested_kind: str | None = None) -> ValidatedMediaFile:
    """Validate uploaded job media strictly via magic bytes, kind, and size."""
    if requested_kind == "audio":
        raise ValidationError({"kind": "آپلود فایل صوتی در این مرحله فعال نیست."})

    if requested_kind is not None and requested_kind not in {"image", "video"}:
        raise ValidationError({"kind": "نوع مدیا باید image یا video باشد."})

    size = int(getattr(uploaded_file, "size", 0) or 0)
    if size <= 0:
        raise ValidationError({"file": "فایل ارسال‌شده خالی است."})

    header = _read_magic_header(uploaded_file, 64)
    image_ext = _detect_image_extension(header, uploaded_file)
    video_ext = None if image_ext else _detect_video_extension(header)

    if image_ext:
        if requested_kind == "video":
            raise ValidationError({"file": "فایل انتخاب‌شده ویدیو معتبر نیست."})
        if size > MAX_IMAGE_SIZE_BYTES:
            raise ValidationError({"file": "حجم هر تصویر نباید بیشتر از ۵ مگابایت باشد."})
        return ValidatedMediaFile(kind="image", extension=image_ext, size=size)

    if video_ext:
        if requested_kind == "image":
            raise ValidationError({"file": "فایل انتخاب‌شده تصویر معتبر نیست."})
        if size > MAX_VIDEO_SIZE_BYTES:
            raise ValidationError({"file": "حجم ویدیو نباید بیشتر از ۵۰ مگابایت باشد."})
        return ValidatedMediaFile(kind="video", extension=video_ext, size=size)

    raise ValidationError(
        {
            "file": "فرمت فایل مجاز نیست. فقط تصاویر jpeg/png/webp و ویدیوهای mp4/webm پشتیبانی می‌شوند."
        }
    )
