from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.develop.services.events import DEVELOP_GROUP_NAME


class DevelopStreamConsumer(AsyncJsonWebsocketConsumer):
    """Real-time WebSocket stream for /develop prompt execution, build logs, and deployments."""

    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated or not (user.is_staff or user.is_superuser):
            await self.close(code=4403)
            return

        await self.channel_layer.group_add(DEVELOP_GROUP_NAME, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard(DEVELOP_GROUP_NAME, self.channel_name)

    async def develop_event(self, event):
        payload = event.get("payload", {})
        await self.send_json(payload)
