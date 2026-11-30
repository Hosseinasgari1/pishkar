import asyncio
import time

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.core.cache import cache

from apps.chat.middleware import authenticate_access_token
from apps.chat.models import Message, WorkRoom
from apps.chat.serializers import build_attachment_download_url
from apps.chat.services import (
    ChatWorkflowError,
    get_total_unread_count,
    mark_room_read,
    room_group_name,
    send_message,
    user_group_name,
)


@database_sync_to_async
def _is_room_member(room_id: int, user_id: int) -> bool:
    room = WorkRoom.objects.filter(pk=room_id).only("employer_id", "worker_id").first()
    if room is None:
        return False
    return user_id in {room.employer_id, room.worker_id}


class RoomConsumer(AsyncJsonWebsocketConsumer):
    """Real-time WebSocket consumer for a single WorkRoom (message.new, message.read, typing)."""

    async def connect(self):
        self.room_id = int(self.scope["url_route"]["kwargs"]["room_id"])
        self.room_group = room_group_name(self.room_id)
        self.authenticated = False
        self.user = self.scope.get("user")
        self._auth_timeout_task = None

        if self.scope.get("has_query_token"):
            if not (self.user and self.user.is_authenticated):
                await self.close(code=4401)
                return
            is_member = await _is_room_member(self.room_id, self.user.id)
            if not is_member:
                await self.close(code=4403)
                return
            self.authenticated = True
            await self.channel_layer.group_add(self.room_group, self.channel_name)
            await self.accept()
            return

        # Allow first-message auth handshake if no query token was supplied
        await self.accept()
        self._auth_timeout_task = asyncio.create_task(self._close_if_unauthenticated())

    async def _close_if_unauthenticated(self):
        await asyncio.sleep(5)
        if not self.authenticated:
            await self.close(code=4401)

    async def disconnect(self, close_code):
        if self._auth_timeout_task and not self._auth_timeout_task.done():
            self._auth_timeout_task.cancel()
        if self.authenticated:
            await self.channel_layer.group_discard(self.room_group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            return

        msg_type = content.get("type")

        if not self.authenticated:
            if msg_type != "auth":
                await self.close(code=4401)
                return
            user = await authenticate_access_token(str(content.get("token", "")).strip())
            if not (user and user.is_authenticated):
                await self.close(code=4401)
                return
            is_member = await _is_room_member(self.room_id, user.id)
            if not is_member:
                await self.close(code=4403)
                return
            self.user = user
            self.authenticated = True
            if self._auth_timeout_task and not self._auth_timeout_task.done():
                self._auth_timeout_task.cancel()
            await self.channel_layer.group_add(self.room_group, self.channel_name)
            await self.send_json({"type": "auth.ok", "room_id": self.room_id})
            return

        if msg_type == "message.send":
            body = content.get("body", "")
            if not isinstance(body, str):
                body = str(body)
            try:
                await database_sync_to_async(send_message)(
                    room_id=self.room_id,
                    sender=self.user,
                    body=body,
                    kind=Message.Kind.TEXT,
                )
            except ChatWorkflowError as exc:
                await self.send_json({"type": "error", "detail": str(exc)})
            return

        if msg_type == "message.read":
            raw_mid = content.get("message_id")
            message_id = int(raw_mid) if raw_mid is not None else None
            try:
                await database_sync_to_async(mark_room_read)(
                    room_id=self.room_id,
                    user=self.user,
                    message_id=message_id,
                )
            except ChatWorkflowError as exc:
                await self.send_json({"type": "error", "detail": str(exc)})
            return

        if msg_type == "typing":
            rl_key = f"chat_typing:{self.room_id}:{self.user.id}"
            now = time.time()
            last = cache.get(rl_key)
            if last and (now - float(last)) < 1.5:
                return
            cache.set(rl_key, now, timeout=3)
            await self.channel_layer.group_send(
                self.room_group,
                {
                    "type": "chat.typing",
                    "room_id": self.room_id,
                    "user_id": self.user.id,
                },
            )

    async def chat_message_new(self, event):
        if not self.authenticated:
            return
        msg = dict(event["message"])
        if msg.get("attachment_url"):
            msg["attachment_url"] = build_attachment_download_url(
                self.room_id,
                int(msg["id"]),
                user_id=self.user.id,
            )
        await self.send_json({"type": "message.new", "message": msg})

    async def chat_message_read(self, event):
        if not self.authenticated:
            return
        await self.send_json(
            {
                "type": "message.read",
                "room_id": event["room_id"],
                "user_id": event["user_id"],
                "last_read_message_id": event["last_read_message_id"],
            }
        )

    async def chat_typing(self, event):
        if not self.authenticated or event["user_id"] == self.user.id:
            return
        await self.send_json(
            {
                "type": "typing",
                "room_id": event["room_id"],
                "user_id": event["user_id"],
            }
        )


class UserNotificationConsumer(AsyncJsonWebsocketConsumer):
    """Per-user WebSocket channel for live unread badge and room list updates."""

    async def connect(self):
        self.authenticated = False
        self.user = self.scope.get("user")
        self.user_group = None
        self._auth_timeout_task = None

        if self.scope.get("has_query_token"):
            if not (self.user and self.user.is_authenticated):
                await self.close(code=4401)
                return
            self.user_group = user_group_name(self.user.id)
            self.authenticated = True
            await self.channel_layer.group_add(self.user_group, self.channel_name)
            await self.accept()
            unread = await database_sync_to_async(get_total_unread_count)(self.user.id)
            await self.send_json({"type": "unread.update", "unread_count": unread})
            return

        await self.accept()
        self._auth_timeout_task = asyncio.create_task(self._close_if_unauthenticated())

    async def _close_if_unauthenticated(self):
        await asyncio.sleep(5)
        if not self.authenticated:
            await self.close(code=4401)

    async def disconnect(self, close_code):
        if self._auth_timeout_task and not self._auth_timeout_task.done():
            self._auth_timeout_task.cancel()
        if self.authenticated and self.user_group:
            await self.channel_layer.group_discard(self.user_group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            return
        if not self.authenticated and content.get("type") == "auth":
            user = await authenticate_access_token(str(content.get("token", "")).strip())
            if not (user and user.is_authenticated):
                await self.close(code=4401)
                return
            self.user = user
            self.user_group = user_group_name(user.id)
            self.authenticated = True
            if self._auth_timeout_task and not self._auth_timeout_task.done():
                self._auth_timeout_task.cancel()
            await self.channel_layer.group_add(self.user_group, self.channel_name)
            unread = await database_sync_to_async(get_total_unread_count)(user.id)
            await self.send_json({"type": "unread.update", "unread_count": unread})

    async def user_unread_update(self, event):
        if not self.authenticated:
            return
        await self.send_json(
            {
                "type": "unread.update",
                "unread_count": event["unread_count"],
                "room_id": event.get("room_id"),
            }
        )
