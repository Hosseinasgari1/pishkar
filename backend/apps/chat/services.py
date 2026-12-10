import logging
import time

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Max, Q

from apps.chat.filters import mask_contact_info
from apps.chat.models import (
    Message,
    RoomMember,
    SocialChannelMember,
    SocialMessage,
    Workshop,
    WorkRoom,
)
from apps.chat.serializers import serialize_message
from apps.jobs.models import JobRequest

logger = logging.getLogger(__name__)


class ChatWorkflowError(Exception):
    """Base error for chat room and messaging workflows."""


class ChatPermissionError(ChatWorkflowError):
    """Raised when user is not a member of the target room or workshop."""


class ChatRateLimitError(ChatWorkflowError):
    """Raised when a user exceeds the per-minute message rate limit."""


def room_group_name(room_id: int) -> str:
    return f"chat_room_{room_id}"


def user_group_name(user_id: int) -> str:
    return f"user_notify_{user_id}"


def _safe_group_send(group: str, event: dict) -> None:
    try:
        channel_layer = get_channel_layer()
        if channel_layer is not None:
            async_to_sync(channel_layer.group_send)(group, event)
    except Exception:
        logger.warning("Failed to broadcast channel event to %s", group, exc_info=True)


def enforce_message_rate_limit(user_id: int) -> None:
    """Enforce per-user sliding 60s message rate limit shared by REST and WebSocket."""
    limit = int(getattr(settings, "CHAT_MESSAGE_RATE_LIMIT", 30))
    if limit <= 0:
        return
    now = time.time()
    cutoff = now - 60.0
    key = f"chat_msg_rl:{user_id}"
    timestamps = [ts for ts in (cache.get(key) or []) if ts > cutoff]
    if len(timestamps) >= limit:
        raise ChatRateLimitError("تعداد پیام‌های ارسالی بیش از حد مجاز است. لطفاً کمی صبر کنید.")
    timestamps.append(now)
    cache.set(key, timestamps, timeout=65)


def get_room_unread_count(room_id: int, user_id: int) -> int:
    member = RoomMember.objects.filter(room_id=room_id, user_id=user_id).first()
    last_read = member.last_read_message_id if member else 0
    return (
        Message.objects.filter(room_id=room_id, id__gt=last_read)
        .exclude(sender_id=user_id)
        .count()
    )


def get_total_unread_count(user_id: int) -> int:
    rooms = WorkRoom.objects.filter(Q(employer_id=user_id) | Q(worker_id=user_id)).values_list(
        "id", flat=True
    )
    room_ids = list(rooms)
    total = 0
    if room_ids:
        read_map = dict(
            RoomMember.objects.filter(room_id__in=room_ids, user_id=user_id).values_list(
                "room_id", "last_read_message_id"
            )
        )
        for rid in room_ids:
            last_read = read_map.get(rid, 0)
            total += (
                Message.objects.filter(room_id=rid, id__gt=last_read)
                .exclude(sender_id=user_id)
                .count()
            )

    social_memberships = list(
        SocialChannelMember.objects.filter(
            user_id=user_id,
            status=SocialChannelMember.Status.ACTIVE,
        ).values_list("channel_id", "last_read_message_id")
    )
    for cid, last_read in social_memberships:
        total += (
            SocialMessage.objects.filter(channel_id=cid, id__gt=last_read)
            .exclude(sender_id=user_id)
            .count()
        )
    return total


def _broadcast_user_unread(user_id: int, room_id: int) -> None:
    _safe_group_send(
        user_group_name(user_id),
        {
            "type": "user.unread_update",
            "unread_count": get_total_unread_count(user_id),
            "room_id": room_id,
        },
    )


def create_rooms_for_matched_request(
    job_request: JobRequest,
    worker_ids: list[int],
) -> tuple[Workshop | None, list[WorkRoom]]:
    """Idempotently create Workshop (when >1 worker) and WorkRooms + initial system message."""
    unique_worker_ids = list(dict.fromkeys(worker_ids))
    if not unique_worker_ids:
        return None, []

    workshop: Workshop | None = None
    existing_workshop = Workshop.objects.filter(request=job_request).first()
    if existing_workshop is not None:
        workshop = existing_workshop
    elif len(unique_worker_ids) > 1:
        raw_title = (job_request.description or "").strip().splitlines()[0] if job_request.description else ""
        title = (raw_title or f"کارگاه درخواست #{job_request.id}")[:150]
        workshop, _ = Workshop.objects.get_or_create(
            request=job_request,
            defaults={
                "employer": job_request.employer,
                "title": title,
            },
        )

    rooms: list[WorkRoom] = []
    media_count = job_request.media.count()
    category_name = job_request.category.name if job_request.category_id else ""
    summary_snippet = (job_request.description or "").strip()
    if len(summary_snippet) > 260:
        summary_snippet = f"{summary_snippet[:260]}..."

    for worker_id in unique_worker_ids:
        room, created = WorkRoom.objects.get_or_create(
            request=job_request,
            worker_id=worker_id,
            defaults={
                "employer": job_request.employer,
                "workshop": workshop,
                "status": WorkRoom.Status.ACTIVE,
            },
        )
        if workshop is not None and room.workshop_id is None:
            room.workshop = workshop
            room.save(update_fields=["workshop"])

        RoomMember.objects.get_or_create(room=room, user=job_request.employer)
        RoomMember.objects.get_or_create(room=room, user_id=worker_id)

        if created:
            lines = [
                "اتاق کار ایجاد شد.",
                f"دسته تخصصی: {category_name}" if category_name else "",
                f"خلاصه درخواست: {summary_snippet}" if summary_snippet else "",
                (
                    f"این درخواست دارای {media_count} فایل/مدیا ضمیمه است که از بخش «جزئیات کار» قابل مشاهده می‌باشد."
                    if media_count > 0
                    else ""
                ),
            ]
            sys_body = "\n".join(line for line in lines if line)
            sys_msg = Message.objects.create(
                room=room,
                sender=None,
                kind=Message.Kind.SYSTEM,
                body=sys_body,
            )
            room.last_message_at = sys_msg.created_at
            room.save(update_fields=["last_message_at"])

            emp_id = room.employer_id
            wrk_id = room.worker_id
            rid = room.id
            transaction.on_commit(lambda r=rid, e=emp_id, w=wrk_id: (
                _broadcast_user_unread(e, r),
                _broadcast_user_unread(w, r),
            ))

        rooms.append(room)

    return workshop, rooms


def send_message(
    *,
    room_id: int,
    sender=None,
    body: str = "",
    kind: str | None = None,
    attachment=None,
    attachment_name: str = "",
    attachment_size: int | None = None,
    attachment_mime: str = "",
    meta: dict | None = None,
) -> Message:
    """Validate, mask contact info, persist, update read-state, and broadcast a room message."""
    cleaned_body = (body or "").replace("\x00", "").strip()
    max_len = int(getattr(settings, "CHAT_MESSAGE_MAX_LENGTH", 2000))
    if len(cleaned_body) > max_len:
        raise ChatWorkflowError(f"متن پیام نمی‌تواند بیشتر از {max_len} کاراکتر باشد.")

    if attachment is None and not cleaned_body:
        raise ChatWorkflowError("متن پیام یا فایل ضمیمه الزامی است.")

    resolved_kind = kind
    if resolved_kind is None:
        resolved_kind = Message.Kind.FILE if attachment is not None else Message.Kind.TEXT

    if sender is not None and resolved_kind != Message.Kind.SYSTEM:
        enforce_message_rate_limit(sender.id)
        if cleaned_body:
            cleaned_body = mask_contact_info(
                cleaned_body,
                room_id=room_id,
                sender_id=sender.id,
            )

    with transaction.atomic():
        room = WorkRoom.objects.select_related("employer", "worker").filter(pk=room_id).first()
        if room is None:
            raise ChatPermissionError("اتاق کار یافت نشد.")

        if resolved_kind != Message.Kind.SYSTEM:
            if sender is None or sender.id not in {room.employer_id, room.worker_id}:
                raise ChatPermissionError("شما عضو این اتاق کار نیستید.")

            if room.status != WorkRoom.Status.ACTIVE:
                raise ChatWorkflowError("ارسال پیام در اتاق تکمیل‌شده یا لغوشده مجاز نیست.")

        msg = Message.objects.create(
            room=room,
            sender=sender,
            kind=resolved_kind,
            body=cleaned_body,
            attachment=attachment,
            attachment_name=attachment_name,
            attachment_size=attachment_size,
            attachment_mime=attachment_mime,
            meta=meta or {},
        )

        room.last_message_at = msg.created_at
        room.save(update_fields=["last_message_at"])

        if sender is not None:
            member, _ = RoomMember.objects.get_or_create(room=room, user=sender)
            if msg.id > member.last_read_message_id:
                member.last_read_message_id = msg.id
                member.save(update_fields=["last_read_message_id", "updated_at"])

        msg_payload = serialize_message(msg, viewer_id=None)
        emp_id = room.employer_id
        wrk_id = room.worker_id
        rid = room.id

        def _after_commit():
            _safe_group_send(
                room_group_name(rid),
                {
                    "type": "chat.message_new",
                    "message": msg_payload,
                },
            )
            _broadcast_user_unread(emp_id, rid)
            _broadcast_user_unread(wrk_id, rid)

        transaction.on_commit(_after_commit)
        return msg


def mark_room_read(
    *,
    room_id: int,
    user,
    message_id: int | None = None,
) -> int:
    """Advance the user's read pointer in a room and notify listeners."""
    with transaction.atomic():
        room = WorkRoom.objects.filter(pk=room_id).first()
        if room is None or user.id not in {room.employer_id, room.worker_id}:
            raise ChatPermissionError("شما عضو این اتاق کار نیستید.")

        latest_id = (
            Message.objects.filter(room_id=room_id).aggregate(max_id=Max("id"))["max_id"] or 0
        )
        target_id = latest_id if message_id is None else min(int(message_id), latest_id)

        member, _ = RoomMember.objects.get_or_create(room=room, user=user)
        if target_id > member.last_read_message_id:
            member.last_read_message_id = target_id
            member.save(update_fields=["last_read_message_id", "updated_at"])

        effective_read_id = member.last_read_message_id
        uid = user.id
        rid = room.id

        def _after_commit():
            _safe_group_send(
                room_group_name(rid),
                {
                    "type": "chat.message_read",
                    "room_id": rid,
                    "user_id": uid,
                    "last_read_message_id": effective_read_id,
                },
            )
            _broadcast_user_unread(uid, rid)

        transaction.on_commit(_after_commit)
        return effective_read_id
