import hashlib
import hmac
import time

from django.conf import settings


def _sign_payload(prefix: str, payload: str) -> str:
    key = settings.SECRET_KEY.encode("utf-8")
    msg = f"{prefix}:{payload}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def make_preview_cookie_value(user_id: int) -> str:
    issued_at = int(time.time())
    payload = f"{user_id}.{issued_at}"
    sig = _sign_payload("preview-cookie", payload)
    return f"{payload}.{sig}"


def verify_preview_cookie_value(raw_value: str | None) -> bool:
    if not raw_value or not isinstance(raw_value, str):
        return False
    parts = raw_value.strip().split(".")
    if len(parts) != 3:
        return False
    user_part, ts_part, sig_part = parts
    try:
        int(user_part)
        issued_at = int(ts_part)
    except ValueError:
        return False

    ttl = max(60, int(getattr(settings, "DEVELOP_PREVIEW_COOKIE_TTL", 43200)))
    if time.time() - issued_at > ttl or issued_at - time.time() > 60:
        return False

    expected = _sign_payload("preview-cookie", f"{user_part}.{ts_part}")
    return hmac.compare_digest(sig_part, expected)


def make_preview_ticket(user_id: int) -> str:
    issued_at = int(time.time())
    payload = f"{user_id}.{issued_at}"
    sig = _sign_payload("preview-ticket", payload)
    return f"{payload}.{sig}"


def verify_preview_ticket(raw_ticket: str | None, ttl_seconds: int = 90) -> int | None:
    if not raw_ticket or not isinstance(raw_ticket, str):
        return None
    parts = raw_ticket.strip().split(".")
    if len(parts) != 3:
        return None
    user_part, ts_part, sig_part = parts
    try:
        user_id = int(user_part)
        issued_at = int(ts_part)
    except ValueError:
        return None

    if time.time() - issued_at > ttl_seconds or issued_at - time.time() > 30:
        return None

    expected = _sign_payload("preview-ticket", f"{user_part}.{ts_part}")
    if not hmac.compare_digest(sig_part, expected):
        return None
    return user_id


def sanitize_preview_target(raw_to: str | None, fallback: str = "/preview/") -> str:
    target = (raw_to or "").strip()
    if not target or not target.startswith("/") or target.startswith("//"):
        return fallback
    if target.startswith("/develop") or target.startswith("/api/develop"):
        return fallback
    if target == "/preview":
        return "/preview/"
    if target.startswith("/preview/"):
        return target
    if target == "/":
        return "/preview/"
    return f"/preview{target}"
