from django.urls import path

from apps.develop.consumers import DevelopStreamConsumer

websocket_urlpatterns = [
    path("ws/develop/", DevelopStreamConsumer.as_asgi()),
]
