from django.conf import settings
from django.core import signing
from django.urls import reverse
from rest_framework import serializers

from apps.chat.models import (
    Message,
    SocialChannel,
    SocialChannelMember,
    SocialMessage,
    Workshop,
    WorkRoom,
)
from apps.jobs.serializers import JobMediaSerializer


def make_attachment_token(room_id: int, message_id: int, user_id: int) -> str:
    signer = signing.TimestampSigner(salt=settings.CHAT_ATTACHMENT_SIGNING_SALT)
    return signer.sign_object({"r": room_id, "m": message_id, "u": user_id})


def verify_attachment_token(token: str, room_id: int, message_id: int) -> int | None:
    signer = signing.TimestampSigner(salt=settings.CHAT_ATTACHMENT_SIGNING_SALT)
    max_age = int(getattr(settings, "CHAT_ATTACHMENT_URL_TTL", 300))
    try:
        payload = signer.unsign_object(token, max_age=max_age)
    except (signing.BadSignature, signing.SignatureExpired):
        return None
    if not isinstance(payload, dict):
        return None
    if payload.get("r") != room_id or payload.get("m") != message_id:
        return None
    uid = payload.get("u")
    return uid if isinstance(uid, int) else None


def build_attachment_download_url(
    room_id: int,
    message_id: int,
    user_id: int | None = None,
    request=None,
) -> str:
    path = reverse("chat-attachment-download", kwargs={"pk": room_id, "mid": message_id})
    if user_id is not None:
        token = make_attachment_token(room_id, message_id, user_id)
        path = f"{path}?token={token}"
    return request.build_absolute_uri(path) if request else path


def serialize_user_summary(user, role_in_room: str, request=None) -> dict:
    """Safe public summary of a room participant (strictly excludes phone/username)."""
    profile = getattr(user, "profile", None)
    avatar_url = None
    if profile and profile.avatar:
        avatar_url = (
            request.build_absolute_uri(profile.avatar.url)
            if request
            else profile.avatar.url
        )
    return {
        "id": user.id,
        "full_name": (profile.full_name if profile and profile.full_name else "کاربر پیشکار"),
        "headline": profile.headline if profile else "",
        "city": profile.city if profile else "",
        "avatar": avatar_url,
        "is_verified": bool(user.is_phone_verified and profile and profile.is_completed),
        "role_in_room": role_in_room,
    }


def serialize_message(
    msg: Message,
    *,
    viewer_id: int | None = None,
    request=None,
) -> dict:
    attachment_url = None
    if msg.attachment:
        attachment_url = build_attachment_download_url(
            msg.room_id,
            msg.id,
            user_id=viewer_id,
            request=request,
        )

    sender_name = None
    if msg.sender_id is not None and msg.sender is not None:
        sender_profile = getattr(msg.sender, "profile", None)
        sender_name = (
            sender_profile.full_name
            if sender_profile and sender_profile.full_name
            else "کاربر پیشکار"
        )

    return {
        "id": msg.id,
        "room_id": msg.room_id,
        "sender_id": msg.sender_id,
        "sender_name": sender_name,
        "kind": msg.kind,
        "body": msg.body,
        "attachment_url": attachment_url,
        "attachment_name": msg.attachment_name,
        "attachment_size": msg.attachment_size,
        "attachment_mime": msg.attachment_mime,
        "meta": msg.meta or {},
        "created_at": msg.created_at.isoformat(),
    }


class MessageSerializer(serializers.ModelSerializer):
    room_id = serializers.IntegerField(read_only=True)
    sender_id = serializers.IntegerField(read_only=True)
    sender_name = serializers.SerializerMethodField()
    attachment_url = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = (
            "id",
            "room_id",
            "sender_id",
            "sender_name",
            "kind",
            "body",
            "attachment_url",
            "attachment_name",
            "attachment_size",
            "attachment_mime",
            "meta",
            "created_at",
        )

    def get_sender_name(self, obj: Message) -> str | None:
        if obj.sender_id is None or obj.sender is None:
            return None
        profile = getattr(obj.sender, "profile", None)
        return profile.full_name if profile and profile.full_name else "کاربر پیشکار"

    def get_attachment_url(self, obj: Message) -> str | None:
        if not obj.attachment:
            return None
        request = self.context.get("request")
        viewer_id = self.context.get("viewer_id")
        if viewer_id is None and request is not None and request.user.is_authenticated:
            viewer_id = request.user.id
        return build_attachment_download_url(
            obj.room_id,
            obj.id,
            user_id=viewer_id,
            request=request,
        )


def serialize_room_summary(
    room: WorkRoom,
    *,
    viewer_id: int,
    unread_count: int = 0,
    last_message: Message | None = None,
    other_last_read_id: int = 0,
    request=None,
) -> dict:
    if room.employer_id == viewer_id:
        counterpart = serialize_user_summary(room.worker, "worker", request=request)
        my_role = "employer"
    else:
        counterpart = serialize_user_summary(room.employer, "employer", request=request)
        my_role = "worker"

    req = room.request
    return {
        "id": room.id,
        "request_id": room.request_id,
        "workshop_id": room.workshop_id,
        "workshop_title": room.workshop.title if room.workshop else None,
        "status": room.status,
        "my_role": my_role,
        "counterpart": counterpart,
        "job_summary": {
            "id": req.id,
            "category_name": req.category.name if req.category else "",
            "description": req.description,
            "work_mode": req.work_mode,
            "workers_needed": req.workers_needed,
            "is_urgent": req.is_urgent,
            "start_at": req.start_at.isoformat() if req.start_at else None,
        },
        "last_message": (
            serialize_message(last_message, viewer_id=viewer_id, request=request)
            if last_message is not None
            else None
        ),
        "unread_count": unread_count,
        "other_last_read_message_id": other_last_read_id,
        "last_message_at": room.last_message_at.isoformat() if room.last_message_at else None,
        "created_at": room.created_at.isoformat(),
        "deposit_requested_amount": room.deposit_requested_amount,
        "agreed_amount": room.agreed_amount,
        "worker_arrived_at": room.worker_arrived_at.isoformat() if room.worker_arrived_at else None,
        "arrival_confirmed_at": (
            room.arrival_confirmed_at.isoformat() if room.arrival_confirmed_at else None
        ),
        "worker_marked_done_at": (
            room.worker_marked_done_at.isoformat() if room.worker_marked_done_at else None
        ),
        "completed_at": room.completed_at.isoformat() if room.completed_at else None,
        "cancelled_at": room.cancelled_at.isoformat() if room.cancelled_at else None,
    }


def serialize_room_detail(
    room: WorkRoom,
    *,
    viewer_id: int,
    unread_count: int = 0,
    other_last_read_id: int = 0,
    request=None,
) -> dict:
    base = serialize_room_summary(
        room,
        viewer_id=viewer_id,
        unread_count=unread_count,
        other_last_read_id=other_last_read_id,
        request=request,
    )
    req = room.request
    base["job_detail"] = {
        "id": req.id,
        "category_name": req.category.name if req.category else "",
        "description": req.description,
        "metrics": req.metrics or {},
        "work_mode": req.work_mode,
        "workers_needed": req.workers_needed,
        "is_urgent": req.is_urgent,
        "start_at": req.start_at.isoformat() if req.start_at else None,
        "address": req.address,
        "media": JobMediaSerializer(req.media.all(), many=True, context={"request": request}).data,
    }
    return base


def serialize_workshop_detail(
    workshop: Workshop,
    *,
    viewer_id: int,
    rooms_payload: list[dict],
) -> dict:
    req = workshop.request
    return {
        "id": workshop.id,
        "request_id": workshop.request_id,
        "title": workshop.title,
        "category_name": req.category.name if req.category else "",
        "description": req.description,
        "workers_needed": req.workers_needed,
        "created_at": workshop.created_at.isoformat(),
        "rooms": rooms_payload,
    }


def serialize_social_message(msg: SocialMessage, *, request=None) -> dict:
    sender_name = None
    sender_avatar = None
    if msg.sender_id is not None and msg.sender is not None:
        sender_profile = getattr(msg.sender, "profile", None)
        sender_name = (
            sender_profile.full_name
            if sender_profile and sender_profile.full_name
            else msg.sender.username
        )
        if sender_profile and sender_profile.avatar:
            sender_avatar = (
                request.build_absolute_uri(sender_profile.avatar.url)
                if request
                else sender_profile.avatar.url
            )
    return {
        "id": msg.id,
        "channel_id": msg.channel_id,
        "sender_id": msg.sender_id,
        "sender_name": sender_name,
        "sender_avatar": sender_avatar,
        "kind": msg.kind,
        "body": msg.body,
        "created_at": msg.created_at.isoformat(),
    }


def serialize_social_channel_summary(
    channel: SocialChannel,
    *,
    viewer_id: int,
    unread_count: int = 0,
    last_message: SocialMessage | None = None,
    request=None,
) -> dict:
    members = list(channel.members.all())
    active_members = [m for m in members if m.status == SocialChannelMember.Status.ACTIVE]
    invited_members = [m for m in members if m.status == SocialChannelMember.Status.INVITED]
    viewer_membership = next((m for m in members if m.user_id == viewer_id), None)

    counterpart = None
    display_title = channel.title
    if channel.channel_type == SocialChannel.ChannelType.DIRECT:
        other_member = next((m for m in active_members if m.user_id != viewer_id), None)
        if other_member is not None:
            counterpart = serialize_user_summary(
                other_member.user, other_member.role, request=request
            )
            display_title = counterpart["full_name"]

    skill_cat = None
    if channel.skill_category is not None:
        skill_cat = {
            "id": channel.skill_category.id,
            "name": channel.skill_category.name,
            "parent_name": (
                channel.skill_category.parent.name
                if channel.skill_category.parent_id
                else None
            ),
        }

    return {
        "id": channel.id,
        "channel_type": channel.channel_type,
        "channel_type_label": channel.get_channel_type_display(),
        "title": display_title,
        "description": channel.description,
        "creator_id": channel.creator_id,
        "skill_category": skill_cat,
        "counterpart": counterpart,
        "members_count": len(active_members),
        "pending_invites_count": len(invited_members),
        "my_role": viewer_membership.role if viewer_membership else "member",
        "unread_count": unread_count,
        "last_message": (
            serialize_social_message(last_message, request=request)
            if last_message is not None
            else None
        ),
        "last_message_at": channel.last_message_at.isoformat() if channel.last_message_at else None,
        "created_at": channel.created_at.isoformat(),
    }


def serialize_social_channel_detail(
    channel: SocialChannel,
    *,
    viewer_id: int,
    unread_count: int = 0,
    request=None,
) -> dict:
    base = serialize_social_channel_summary(
        channel,
        viewer_id=viewer_id,
        unread_count=unread_count,
        request=request,
    )
    members_payload = []
    pending_payload = []
    for m in channel.members.all():
        entry = {
            "membership_id": m.id,
            "status": m.status,
            "role": m.role,
            **serialize_user_summary(m.user, m.role, request=request),
        }
        if m.status == SocialChannelMember.Status.ACTIVE:
            members_payload.append(entry)
        elif m.status == SocialChannelMember.Status.INVITED:
            pending_payload.append(entry)
    base["members"] = members_payload
    base["pending_members"] = pending_payload
    return base


def serialize_social_channel_invitation(member: SocialChannelMember, *, request=None) -> dict:
    ch = member.channel
    inviter = member.invited_by or ch.creator
    inviter_summary = serialize_user_summary(inviter, "owner", request=request)
    skill_cat = None
    if ch.skill_category is not None:
        skill_cat = {
            "id": ch.skill_category.id,
            "name": ch.skill_category.name,
            "parent_name": ch.skill_category.parent.name if ch.skill_category.parent_id else None,
        }
    return {
        "id": member.id,
        "channel_id": ch.id,
        "channel_type": ch.channel_type,
        "title": ch.title,
        "description": ch.description,
        "skill_category": skill_cat,
        "inviter_id": inviter.id,
        "inviter_name": inviter_summary["full_name"],
        "inviter_avatar": inviter_summary["avatar"],
        "status": member.status,
        "status_label": member.get_status_display(),
        "created_at": member.created_at.isoformat(),
        "responded_at": member.responded_at.isoformat() if member.responded_at else None,
    }
