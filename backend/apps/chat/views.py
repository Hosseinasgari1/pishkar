from urllib.parse import quote

from django.db import transaction
from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.chat.media import validate_chat_attachment
from apps.chat.models import (
    Message,
    RoomMember,
    SocialChannel,
    SocialChannelMember,
    SocialMessage,
    Workshop,
    WorkRoom,
)
from apps.chat.serializers import (
    MessageSerializer,
    serialize_room_detail,
    serialize_room_summary,
    serialize_social_channel_detail,
    serialize_social_channel_invitation,
    serialize_social_channel_summary,
    serialize_social_message,
    serialize_workshop_detail,
    verify_attachment_token,
)
from apps.chat.services import (
    ChatPermissionError,
    ChatRateLimitError,
    ChatWorkflowError,
    enforce_message_rate_limit,
    get_room_unread_count,
    get_total_unread_count,
    mark_room_read,
    send_message,
)
from apps.jobs.permissions import IsVerifiedProfileUser
from apps.profiles.models import SkillCategory
from apps.profiles.serializers import _get_colleague_ids


def _room_base_queryset():
    return WorkRoom.objects.select_related(
        "request",
        "request__category",
        "workshop",
        "employer",
        "employer__profile",
        "worker",
        "worker__profile",
    ).prefetch_related("request__media", "members")


def _get_room_for_member(room_id: int, user) -> tuple[WorkRoom | None, Response | None]:
    room = _room_base_queryset().filter(pk=room_id).first()
    if room is None:
        return None, Response({"detail": "اتاق کار یافت نشد."}, status=status.HTTP_404_NOT_FOUND)
    if user.id not in {room.employer_id, room.worker_id}:
        return None, Response(
            {"detail": "شما اجازه دسترسی به این اتاق کار را ندارید."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return room, None


def _build_room_meta(room: WorkRoom, viewer_id: int) -> tuple[int, int, Message | None]:
    members_by_uid = {m.user_id: m.last_read_message_id for m in room.members.all()}
    my_last_read = members_by_uid.get(viewer_id, 0)
    other_uid = room.worker_id if room.employer_id == viewer_id else room.employer_id
    other_last_read = members_by_uid.get(other_uid, 0)

    unread = (
        Message.objects.filter(room_id=room.id, id__gt=my_last_read)
        .exclude(sender_id=viewer_id)
        .count()
    )
    last_msg = (
        Message.objects.filter(room_id=room.id)
        .select_related("sender", "sender__profile")
        .order_by("-id")
        .first()
    )
    return unread, other_last_read, last_msg


class WorkRoomListView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request):
        rooms = list(
            _room_base_queryset()
            .filter(Q(employer=request.user) | Q(worker=request.user))
            .order_by("-last_message_at", "-created_at", "-id")
        )
        results = []
        for room in rooms:
            unread, other_last_read, last_msg = _build_room_meta(room, request.user.id)
            results.append(
                serialize_room_summary(
                    room,
                    viewer_id=request.user.id,
                    unread_count=unread,
                    last_message=last_msg,
                    other_last_read_id=other_last_read,
                    request=request,
                )
            )
        return Response(results, status=status.HTTP_200_OK)


class WorkRoomDetailView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None
        unread, other_last_read, _ = _build_room_meta(room, request.user.id)
        return Response(
            serialize_room_detail(
                room,
                viewer_id=request.user.id,
                unread_count=unread,
                other_last_read_id=other_last_read,
                request=request,
            ),
            status=status.HTTP_200_OK,
        )


class WorkRoomMessageListCreateView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None

        raw_limit = request.query_params.get("limit", "30")
        try:
            limit = max(1, min(100, int(raw_limit)))
        except ValueError:
            limit = 30

        qs = (
            Message.objects.filter(room=room)
            .select_related("sender", "sender__profile")
            .order_by("-id")
        )
        before_raw = request.query_params.get("before")
        if before_raw and before_raw.isdigit():
            qs = qs.filter(id__lt=int(before_raw))

        batch_desc = list(qs[: limit + 1])
        has_more = len(batch_desc) > limit
        items_desc = batch_desc[:limit]
        items_asc = list(reversed(items_desc))
        next_before = items_asc[0].id if (has_more and items_asc) else None

        serializer = MessageSerializer(
            items_asc,
            many=True,
            context={"request": request, "viewer_id": request.user.id},
        )
        return Response(
            {
                "results": serializer.data,
                "has_more": has_more,
                "next_before": next_before,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None

        body = request.data.get("body", "")
        if not isinstance(body, str):
            body = str(body)

        try:
            msg = send_message(
                room_id=room.id,
                sender=request.user,
                body=body,
                kind=Message.Kind.TEXT,
            )
        except ChatRateLimitError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except ChatPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ChatWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            MessageSerializer(
                msg,
                context={"request": request, "viewer_id": request.user.id},
            ).data,
            status=status.HTTP_201_CREATED,
        )


class WorkRoomAttachmentUploadView(APIView):
    permission_classes = [IsVerifiedProfileUser]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None

        uploaded_file = request.FILES.get("file")
        if uploaded_file is None:
            return Response(
                {"detail": "فایلی برای ارسال انتخاب نشده است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        validated = validate_chat_attachment(uploaded_file)
        uploaded_file.name = f"attachment.{validated.extension}"
        caption = request.data.get("body", "")
        if not isinstance(caption, str):
            caption = str(caption)

        try:
            msg = send_message(
                room_id=room.id,
                sender=request.user,
                body=caption,
                kind=validated.kind,
                attachment=uploaded_file,
                attachment_name=validated.display_name,
                attachment_size=validated.size,
                attachment_mime=validated.mime_type,
            )
        except ChatRateLimitError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except ChatPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ChatWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            MessageSerializer(
                msg,
                context={"request": request, "viewer_id": request.user.id},
            ).data,
            status=status.HTTP_201_CREATED,
        )


class WorkRoomReadView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def post(self, request, pk: int):
        room, err = _get_room_for_member(pk, request.user)
        if err is not None:
            return err
        assert room is not None

        raw_msg_id = request.data.get("message_id")
        message_id = None
        if raw_msg_id is not None and str(raw_msg_id).strip() != "":
            try:
                message_id = int(raw_msg_id)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "شناسه پیام معتبر نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            last_read = mark_room_read(
                room_id=room.id,
                user=request.user,
                message_id=message_id,
            )
        except ChatPermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(
            {
                "room_id": room.id,
                "last_read_message_id": last_read,
                "unread_count": get_room_unread_count(room.id, request.user.id),
                "total_unread_count": get_total_unread_count(request.user.id),
            },
            status=status.HTTP_200_OK,
        )


class ChatAttachmentDownloadView(APIView):
    """Serve private chat attachments only to room members via auth or short-lived signed token."""

    permission_classes = [AllowAny]

    def get(self, request, pk: int, mid: int):
        message = get_object_or_404(
            Message.objects.select_related("room"),
            pk=mid,
            room_id=pk,
        )
        room = message.room
        member_ids = {room.employer_id, room.worker_id}

        if request.user and request.user.is_authenticated:
            if request.user.id not in member_ids:
                return Response(
                    {"detail": "شما اجازه دریافت این فایل را ندارید."},
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            token = request.query_params.get("token", "")
            token_user_id = verify_attachment_token(token, room.id, message.id) if token else None
            if token_user_id is None or token_user_id not in member_ids:
                return Response(
                    {"detail": "لینک دسترسی نامعتبر یا منقضی شده است."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        if not message.attachment:
            return Response({"detail": "فایل یافت نشد."}, status=status.HTTP_404_NOT_FOUND)

        handle = message.attachment.open("rb")
        content_type = message.attachment_mime or "application/octet-stream"
        as_attachment = message.kind != Message.Kind.IMAGE
        response = FileResponse(handle, content_type=content_type, as_attachment=as_attachment)
        if message.attachment_name:
            encoded_name = quote(message.attachment_name)
            disposition = "attachment" if as_attachment else "inline"
            response["Content-Disposition"] = f"{disposition}; filename*=UTF-8''{encoded_name}"
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, max-age=60"
        return response


class WorkshopDetailView(APIView):
    permission_classes = [IsVerifiedProfileUser]

    def get(self, request, pk: int):
        workshop = get_object_or_404(
            Workshop.objects.select_related("request", "request__category"),
            pk=pk,
        )
        if workshop.employer_id != request.user.id:
            return Response(
                {"detail": "فقط کارفرمای این کارگاه به نمای کلی آن دسترسی دارد."},
                status=status.HTTP_403_FORBIDDEN,
            )

        rooms = list(
            _room_base_queryset()
            .filter(workshop=workshop)
            .order_by("-last_message_at", "-created_at", "id")
        )
        rooms_payload = []
        for room in rooms:
            unread, other_last_read, last_msg = _build_room_meta(room, request.user.id)
            rooms_payload.append(
                serialize_room_summary(
                    room,
                    viewer_id=request.user.id,
                    unread_count=unread,
                    last_message=last_msg,
                    other_last_read_id=other_last_read,
                    request=request,
                )
            )

        return Response(
            serialize_workshop_detail(
                workshop,
                viewer_id=request.user.id,
                rooms_payload=rooms_payload,
            ),
            status=status.HTTP_200_OK,
        )


class UnreadCountView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            {"unread_count": get_total_unread_count(request.user.id)},
            status=status.HTTP_200_OK,
        )


def _social_channel_queryset():
    return SocialChannel.objects.select_related(
        "creator",
        "creator__profile",
        "skill_category",
        "skill_category__parent",
    ).prefetch_related(
        "members",
        "members__user",
        "members__user__profile",
    )


def _get_social_channel_meta(channel: SocialChannel, viewer_id: int) -> tuple[int, SocialMessage | None]:
    viewer_member = next((m for m in channel.members.all() if m.user_id == viewer_id), None)
    last_read = viewer_member.last_read_message_id if viewer_member else 0
    unread = (
        SocialMessage.objects.filter(channel_id=channel.id, id__gt=last_read)
        .exclude(sender_id=viewer_id)
        .count()
    )
    last_msg = (
        SocialMessage.objects.filter(channel_id=channel.id)
        .select_related("sender", "sender__profile")
        .order_by("-id")
        .first()
    )
    return unread, last_msg


def _get_active_social_channel(channel_id: int, user: User) -> tuple[SocialChannel | None, SocialChannelMember | None, Response | None]:
    channel = _social_channel_queryset().filter(pk=channel_id).first()
    if channel is None:
        return None, None, Response({"detail": "گفتگو یافت نشد."}, status=status.HTTP_404_NOT_FOUND)
    membership = next(
        (
            m
            for m in channel.members.all()
            if m.user_id == user.id and m.status == SocialChannelMember.Status.ACTIVE
        ),
        None,
    )
    if membership is None:
        return (
            None,
            None,
            Response(
                {"detail": "شما عضو فعال این گفتگو نیستید."},
                status=status.HTTP_403_FORBIDDEN,
            ),
        )
    return channel, membership, None


def _parse_colleague_member_ids(raw_ids, creator: User) -> tuple[list[int], Response | None]:
    if raw_ids is None:
        return [], None
    if not isinstance(raw_ids, list):
        return [], Response(
            {"detail": "لیست اعضا باید به‌صورت آرایه ارسال شود."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    cleaned: list[int] = []
    seen = {creator.id}
    for val in raw_ids:
        try:
            uid = int(val)
        except (TypeError, ValueError):
            return [], Response(
                {"detail": "شناسه یکی از کاربران نامعتبر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if uid not in seen:
            seen.add(uid)
            cleaned.append(uid)

    if cleaned:
        colleague_ids = _get_colleague_ids(creator)
        invalid = [uid for uid in cleaned if uid not in colleague_ids]
        if invalid:
            return [], Response(
                {"detail": "امکان افزودن افراد فقط از میان همکاران (مخاطبان) شما وجود دارد."},
                status=status.HTTP_400_BAD_REQUEST,
            )
    return cleaned, None


class SocialChannelListView(APIView):
    """List active direct chats, groups, and virtual companies for the current user."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        channel_ids = list(
            SocialChannelMember.objects.filter(
                user=request.user,
                status=SocialChannelMember.Status.ACTIVE,
            ).values_list("channel_id", flat=True)
        )
        channels = list(
            _social_channel_queryset()
            .filter(id__in=channel_ids)
            .order_by("-last_message_at", "-created_at", "-id")
        )
        results = []
        for ch in channels:
            unread, last_msg = _get_social_channel_meta(ch, request.user.id)
            results.append(
                serialize_social_channel_summary(
                    ch,
                    viewer_id=request.user.id,
                    unread_count=unread,
                    last_message=last_msg,
                    request=request,
                )
            )
        return Response(results, status=status.HTTP_200_OK)


class DirectChatStartView(APIView):
    """Start or open a 1:1 direct conversation with an accepted colleague."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            target_id = int(request.data.get("target_user_id"))
        except (TypeError, ValueError):
            return Response(
                {"detail": "شناسه مخاطب نامعتبر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if target_id == request.user.id:
            return Response(
                {"detail": "امکان ایجاد گفتگو با خودتان وجود ندارد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        target = get_object_or_404(
            User, pk=target_id, is_active=True, is_phone_verified=True
        )
        if target.id not in _get_colleague_ids(request.user):
            return Response(
                {"detail": "شروع گفتگوی مستقیم از مخاطبان تنها برای همکاران تاییدشده امکان‌پذیر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            existing = (
                SocialChannel.objects.filter(channel_type=SocialChannel.ChannelType.DIRECT)
                .filter(
                    members__user=request.user,
                    members__status=SocialChannelMember.Status.ACTIVE,
                )
                .filter(
                    members__user=target,
                    members__status=SocialChannelMember.Status.ACTIVE,
                )
                .distinct()
                .first()
            )
            created = False
            if existing is None:
                created = True
                existing = SocialChannel.objects.create(
                    channel_type=SocialChannel.ChannelType.DIRECT,
                    creator=request.user,
                    last_message_at=timezone.now(),
                )
                SocialChannelMember.objects.bulk_create(
                    [
                        SocialChannelMember(
                            channel=existing,
                            user=request.user,
                            role=SocialChannelMember.Role.OWNER,
                            status=SocialChannelMember.Status.ACTIVE,
                        ),
                        SocialChannelMember(
                            channel=existing,
                            user=target,
                            role=SocialChannelMember.Role.MEMBER,
                            status=SocialChannelMember.Status.ACTIVE,
                        ),
                    ]
                )

        fresh = _social_channel_queryset().get(pk=existing.pk)
        unread, _ = _get_social_channel_meta(fresh, request.user.id)
        return Response(
            serialize_social_channel_detail(
                fresh, viewer_id=request.user.id, unread_count=unread, request=request
            ),
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class GroupChannelCreateView(APIView):
    """Create a group chat where selected colleagues join immediately."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        title = (request.data.get("title") or "").strip()
        if not title:
            return Response(
                {"detail": "نام گروه الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        description = (request.data.get("description") or "").strip()
        member_ids, err = _parse_colleague_member_ids(request.data.get("member_ids"), request.user)
        if err is not None:
            return err

        with transaction.atomic():
            now = timezone.now()
            channel = SocialChannel.objects.create(
                channel_type=SocialChannel.ChannelType.GROUP,
                title=title[:160],
                description=description,
                creator=request.user,
                last_message_at=now,
            )
            memberships = [
                SocialChannelMember(
                    channel=channel,
                    user=request.user,
                    role=SocialChannelMember.Role.OWNER,
                    status=SocialChannelMember.Status.ACTIVE,
                )
            ] + [
                SocialChannelMember(
                    channel=channel,
                    user_id=uid,
                    role=SocialChannelMember.Role.MEMBER,
                    status=SocialChannelMember.Status.ACTIVE,
                    invited_by=request.user,
                    responded_at=now,
                )
                for uid in member_ids
            ]
            SocialChannelMember.objects.bulk_create(memberships)
            sys_msg = SocialMessage.objects.create(
                channel=channel,
                sender=request.user,
                kind=SocialMessage.Kind.SYSTEM,
                body=f"گروه «{channel.title}» ایجاد شد.",
            )
            SocialChannelMember.objects.filter(
                channel=channel, user=request.user
            ).update(last_read_message_id=sys_msg.id)

        fresh = _social_channel_queryset().get(pk=channel.pk)
        return Response(
            serialize_social_channel_detail(
                fresh, viewer_id=request.user.id, unread_count=0, request=request
            ),
            status=status.HTTP_201_CREATED,
        )


class VirtualCompanyCreateView(APIView):
    """Create a virtual company under a required SkillCategory; colleague invites require acceptance."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        title = (request.data.get("title") or "").strip()
        if not title:
            return Response(
                {"detail": "نام شرکت مجازی الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            skill_cat_id = int(request.data.get("skill_category_id"))
        except (TypeError, ValueError):
            return Response(
                {"detail": "انتخاب دسته‌بندی مهارتی برای شرکت مجازی الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        skill_category = SkillCategory.objects.filter(pk=skill_cat_id).first()
        if skill_category is None:
            return Response(
                {"detail": "دسته‌بندی مهارتی انتخاب‌شده یافت نشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        description = (request.data.get("description") or "").strip()
        member_ids, err = _parse_colleague_member_ids(request.data.get("member_ids"), request.user)
        if err is not None:
            return err

        with transaction.atomic():
            now = timezone.now()
            channel = SocialChannel.objects.create(
                channel_type=SocialChannel.ChannelType.COMPANY,
                title=title[:160],
                description=description,
                creator=request.user,
                skill_category=skill_category,
                last_message_at=now,
            )
            memberships = [
                SocialChannelMember(
                    channel=channel,
                    user=request.user,
                    role=SocialChannelMember.Role.OWNER,
                    status=SocialChannelMember.Status.ACTIVE,
                )
            ] + [
                SocialChannelMember(
                    channel=channel,
                    user_id=uid,
                    role=SocialChannelMember.Role.MEMBER,
                    status=SocialChannelMember.Status.INVITED,
                    invited_by=request.user,
                )
                for uid in member_ids
            ]
            SocialChannelMember.objects.bulk_create(memberships)
            sys_msg = SocialMessage.objects.create(
                channel=channel,
                sender=request.user,
                kind=SocialMessage.Kind.SYSTEM,
                body=f"شرکت مجازی «{channel.title}» در حوزه {skill_category.name} ایجاد شد.",
            )
            SocialChannelMember.objects.filter(
                channel=channel, user=request.user
            ).update(last_read_message_id=sys_msg.id)

        fresh = _social_channel_queryset().get(pk=channel.pk)
        return Response(
            serialize_social_channel_detail(
                fresh, viewer_id=request.user.id, unread_count=0, request=request
            ),
            status=status.HTTP_201_CREATED,
        )


class VirtualCompanyInvitationListView(APIView):
    """List virtual company membership invitations sent to the current user."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            SocialChannelMember.objects.filter(
                user=request.user,
                channel__channel_type=SocialChannel.ChannelType.COMPANY,
            )
            .exclude(channel__creator=request.user)
            .select_related(
                "channel",
                "channel__creator",
                "channel__creator__profile",
                "channel__skill_category",
                "channel__skill_category__parent",
                "invited_by",
                "invited_by__profile",
            )
            .order_by("-created_at", "-id")
        )
        items = list(qs)
        pending_count = sum(
            1 for m in items if m.status == SocialChannelMember.Status.INVITED
        )
        return Response(
            {
                "pending_count": pending_count,
                "results": [
                    serialize_social_channel_invitation(m, request=request)
                    for m in items
                ],
            },
            status=status.HTTP_200_OK,
        )


class RespondVirtualCompanyInvitationView(APIView):
    """Accept or decline a strict virtual company membership invitation."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        decision = (request.data.get("decision") or "").strip().lower()
        if decision not in {"approve", "reject"}:
            return Response(
                {"detail": "مقدار decision باید approve یا reject باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            member = get_object_or_404(
                SocialChannelMember.objects.select_for_update().select_related(
                    "channel",
                    "channel__creator",
                    "channel__creator__profile",
                    "channel__skill_category",
                    "channel__skill_category__parent",
                    "invited_by",
                    "invited_by__profile",
                    "user",
                    "user__profile",
                ),
                pk=pk,
                user=request.user,
            )
            if member.status != SocialChannelMember.Status.INVITED:
                return Response(
                    {"detail": "به این دعوت‌نامه قبلاً پاسخ داده شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            now = timezone.now()
            member.responded_at = now
            if decision == "approve":
                member.status = SocialChannelMember.Status.ACTIVE
                member.save(update_fields=["status", "responded_at"])
                user_profile = getattr(request.user, "profile", None)
                display_name = (
                    user_profile.full_name
                    if user_profile and user_profile.full_name
                    else request.user.username
                )
                SocialMessage.objects.create(
                    channel=member.channel,
                    sender=request.user,
                    kind=SocialMessage.Kind.SYSTEM,
                    body=f"«{display_name}» عضویت در شرکت مجازی را تایید کرد و به جمع اعضا پیوست.",
                )
                SocialChannel.objects.filter(pk=member.channel_id).update(
                    last_message_at=now
                )
            else:
                member.status = SocialChannelMember.Status.DECLINED
                member.save(update_fields=["status", "responded_at"])

        return Response(
            serialize_social_channel_invitation(member, request=request),
            status=status.HTTP_200_OK,
        )


class SocialChannelDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk: int):
        channel, _, err = _get_active_social_channel(pk, request.user)
        if err is not None:
            return err
        assert channel is not None
        unread, _ = _get_social_channel_meta(channel, request.user.id)
        return Response(
            serialize_social_channel_detail(
                channel,
                viewer_id=request.user.id,
                unread_count=unread,
                request=request,
            ),
            status=status.HTTP_200_OK,
        )


class SocialChannelInviteMembersView(APIView):
    """Add (for group) or invite with confirmation (for virtual company) colleagues to a channel."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        channel, _, err = _get_active_social_channel(pk, request.user)
        if err is not None:
            return err
        assert channel is not None
        if channel.channel_type == SocialChannel.ChannelType.DIRECT:
            return Response(
                {"detail": "به گفتگوی دونفره نمی‌توان عضو جدید اضافه کرد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        member_ids, parse_err = _parse_colleague_member_ids(
            request.data.get("member_ids"), request.user
        )
        if parse_err is not None:
            return parse_err
        if not member_ids:
            return Response(
                {"detail": "حداقل یک همکار را برای افزودن انتخاب کنید."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        target_status = (
            SocialChannelMember.Status.INVITED
            if channel.channel_type == SocialChannel.ChannelType.COMPANY
            else SocialChannelMember.Status.ACTIVE
        )
        now = timezone.now()
        with transaction.atomic():
            for uid in member_ids:
                existing = SocialChannelMember.objects.filter(
                    channel=channel, user_id=uid
                ).first()
                if existing is None:
                    SocialChannelMember.objects.create(
                        channel=channel,
                        user_id=uid,
                        role=SocialChannelMember.Role.MEMBER,
                        status=target_status,
                        invited_by=request.user,
                        responded_at=now if target_status == SocialChannelMember.Status.ACTIVE else None,
                    )
                elif existing.status == SocialChannelMember.Status.DECLINED:
                    existing.status = target_status
                    existing.invited_by = request.user
                    existing.responded_at = (
                        now if target_status == SocialChannelMember.Status.ACTIVE else None
                    )
                    existing.save(update_fields=["status", "invited_by", "responded_at"])

        fresh = _social_channel_queryset().get(pk=channel.pk)
        unread, _ = _get_social_channel_meta(fresh, request.user.id)
        return Response(
            serialize_social_channel_detail(
                fresh, viewer_id=request.user.id, unread_count=unread, request=request
            ),
            status=status.HTTP_200_OK,
        )


class SocialChannelMessageListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk: int):
        channel, _, err = _get_active_social_channel(pk, request.user)
        if err is not None:
            return err
        assert channel is not None

        msgs_desc = list(
            SocialMessage.objects.filter(channel=channel)
            .select_related("sender", "sender__profile")
            .order_by("-id")[:60]
        )
        msgs_asc = list(reversed(msgs_desc))
        return Response(
            {
                "results": [
                    serialize_social_message(m, request=request) for m in msgs_asc
                ]
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request, pk: int):
        channel, membership, err = _get_active_social_channel(pk, request.user)
        if err is not None:
            return err
        assert channel is not None and membership is not None

        body = (request.data.get("body") or "").strip()
        if not body:
            return Response(
                {"detail": "متن پیام نمی‌تواند خالی باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            enforce_message_rate_limit(request.user.id)
        except ChatRateLimitError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        now = timezone.now()
        with transaction.atomic():
            msg = SocialMessage.objects.create(
                channel=channel,
                sender=request.user,
                kind=SocialMessage.Kind.TEXT,
                body=body,
            )
            SocialChannel.objects.filter(pk=channel.pk).update(last_message_at=now)
            SocialChannelMember.objects.filter(pk=membership.pk).update(
                last_read_message_id=msg.id
            )

        return Response(
            serialize_social_message(msg, request=request),
            status=status.HTTP_201_CREATED,
        )


class SocialChannelReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        channel, membership, err = _get_active_social_channel(pk, request.user)
        if err is not None:
            return err
        assert channel is not None and membership is not None

        latest = (
            SocialMessage.objects.filter(channel=channel)
            .order_by("-id")
            .values_list("id", flat=True)
            .first()
            or 0
        )
        if latest > membership.last_read_message_id:
            membership.last_read_message_id = latest
            membership.save(update_fields=["last_read_message_id"])

        return Response(
            {
                "channel_id": channel.id,
                "last_read_message_id": membership.last_read_message_id,
                "total_unread_count": get_total_unread_count(request.user.id),
            },
            status=status.HTTP_200_OK,
        )
