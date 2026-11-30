import logging
import re

logger = logging.getLogger(__name__)

_LINK_PATTERN = re.compile(
    r"(?:https?://)?(?:www\.)?"
    r"(?:t\.me|telegram\.me|telegram\.dog|wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|"
    r"whatsapp\.com|eitaa\.com|rubika\.ir|ble\.ir|soroushplus\.ir|igap\.net|instagram\.com)"
    r"/[^\s]+",
    re.IGNORECASE,
)

_AT_ID_PATTERN = re.compile(r"(?<![A-Za-z0-9_])@[A-Za-z0-9_]{3,64}")

_MOBILE_PHONE_PATTERN = re.compile(
    r"(?:"
    r"(?:\+|00)\s*(?:98|۹۸|٩٨)[\s.\-_]*[9۹٩](?:[\s.\-_]*[0-9۰-۹٠-٩]){9}"
    r"|"
    r"[0۰٠][\s.\-_]*[9۹٩](?:[\s.\-_]*[0-9۰-۹٠-٩]){9}"
    r"|"
    r"(?<![0-9۰-۹٠-٩])[9۹٩](?:[\s.\-_]*[0-9۰-۹٠-٩]){9}(?![0-9۰-۹٠-٩])"
    r")"
)


def mask_contact_info(text: str, *, room_id: int | None = None, sender_id: int | None = None) -> str:
    """Mask phone numbers (Persian/Arabic/ASCII), @handles, and messaging links with logging."""
    if not text:
        return text

    masked_kinds: list[str] = []

    def _sub_link(_m):
        masked_kinds.append("link")
        return "[لینک مخفی شد]"

    def _sub_phone(_m):
        masked_kinds.append("phone")
        return "[شماره مخفی شد]"

    def _sub_handle(_m):
        masked_kinds.append("handle")
        return "[آیدی مخفی شد]"

    result = _LINK_PATTERN.sub(_sub_link, text)
    result = _MOBILE_PHONE_PATTERN.sub(_sub_phone, result)
    result = _AT_ID_PATTERN.sub(_sub_handle, result)

    if masked_kinds:
        logger.warning(
            "Masked contact info in chat message (room=%s, sender=%s, types=%s)",
            room_id,
            sender_id,
            ",".join(sorted(set(masked_kinds))),
        )

    return result
