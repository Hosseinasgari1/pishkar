from urllib.parse import quote

from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.chat.media import validate_chat_attachment
from apps.chat.models import Message, RoomMember, Workshop, WorkRoom
from apps.chat.serializers import (
    MessageSerializer,
    serialize_room_detail,
    serialize_room_summary,
    serialize_workshop_detail,
    verify_attachment_token,
)
from apps.chat.services import (
    ChatPermissionError,
    ChatRateLimitError,
    ChatWorkflowError,
    get_room_unread_count,
    get_total_unread_count,
    mark_room_read,
    send_message,
)
from apps.jobs.permissions import IsVerifiedProfileUser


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
