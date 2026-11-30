from django.urls import path

from apps.chat.consumers import RoomConsumer, UserNotificationConsumer

websocket_urlpatterns = [
    path("ws/rooms/<int:room_id>/", RoomConsumer.as_asgi()),
    path("ws/me/", UserNotificationConsumer.as_asgi()),
]
