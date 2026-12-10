from django.urls import path

from apps.chat.views import (
    ChatAttachmentDownloadView,
    DirectChatStartView,
    GroupChannelCreateView,
    RespondVirtualCompanyInvitationView,
    SocialChannelDetailView,
    SocialChannelInviteMembersView,
    SocialChannelListView,
    SocialChannelMessageListCreateView,
    SocialChannelReadView,
    UnreadCountView,
    VirtualCompanyCreateView,
    VirtualCompanyInvitationListView,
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
    path("messenger/channels/", SocialChannelListView.as_view(), name="messenger-channel-list"),
    path("messenger/direct/", DirectChatStartView.as_view(), name="messenger-direct-start"),
    path("messenger/groups/", GroupChannelCreateView.as_view(), name="messenger-group-create"),
    path(
        "messenger/companies/",
        VirtualCompanyCreateView.as_view(),
        name="messenger-company-create",
    ),
    path(
        "messenger/invitations/",
        VirtualCompanyInvitationListView.as_view(),
        name="messenger-invitation-list",
    ),
    path(
        "messenger/invitations/<int:pk>/respond/",
        RespondVirtualCompanyInvitationView.as_view(),
        name="messenger-invitation-respond",
    ),
    path(
        "messenger/channels/<int:pk>/",
        SocialChannelDetailView.as_view(),
        name="messenger-channel-detail",
    ),
    path(
        "messenger/channels/<int:pk>/invite/",
        SocialChannelInviteMembersView.as_view(),
        name="messenger-channel-invite",
    ),
    path(
        "messenger/channels/<int:pk>/messages/",
        SocialChannelMessageListCreateView.as_view(),
        name="messenger-channel-messages",
    ),
    path(
        "messenger/channels/<int:pk>/read/",
        SocialChannelReadView.as_view(),
        name="messenger-channel-read",
    ),
]
