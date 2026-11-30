from django.urls import path

from apps.chat.views import (
    ChatAttachmentDownloadView,
    UnreadCountView,
    WorkRoomAttachmentUploadView,
    WorkRoomDetailView,
    WorkRoomListView,
    WorkRoomMessageListCreateView,
    WorkRoomReadView,
    WorkshopDetailView,
)

urlpatterns = [
    path("rooms/", WorkRoomListView.as_view(), name="chat-room-list"),
    path("rooms/<int:pk>/", WorkRoomDetailView.as_view(), name="chat-room-detail"),
    path(
        "rooms/<int:pk>/messages/",
        WorkRoomMessageListCreateView.as_view(),
        name="chat-room-messages",
    ),
    path(
        "rooms/<int:pk>/attachments/",
        WorkRoomAttachmentUploadView.as_view(),
        name="chat-room-attachments",
    ),
    path(
        "rooms/<int:pk>/attachments/<int:mid>/download/",
        ChatAttachmentDownloadView.as_view(),
        name="chat-attachment-download",
    ),
    path("rooms/<int:pk>/read/", WorkRoomReadView.as_view(), name="chat-room-read"),
    path("workshops/<int:pk>/", WorkshopDetailView.as_view(), name="chat-workshop-detail"),
    path("me/unread-count/", UnreadCountView.as_view(), name="chat-unread-count"),
]
