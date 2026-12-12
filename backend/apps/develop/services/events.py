import logging
from typing import Any

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger("apps.develop")

DEVELOP_GROUP_NAME = "develop_stream"


def broadcast_develop_event(event_type: str, payload: dict[str, Any] | None = None) -> None:
    """Broadcast a real-time develop studio event to connected staff WebSocket clients."""
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return
    data = {"type": event_type}
    if payload:
        data.update(payload)
    try:
        async_to_sync(channel_layer.group_send)(
            DEVELOP_GROUP_NAME,
            {
                "type": "develop.event",
                "payload": data,
            },
        )
    except Exception as exc:
        logger.debug("Failed to broadcast develop event %s: %s", event_type, exc)
