from django.contrib import admin

from apps.chat.models import Message, RoomMember, Workshop, WorkRoom


@admin.register(Workshop)
class WorkshopAdmin(admin.ModelAdmin):
    list_display = ("id", "request", "employer", "title", "created_at")
    search_fields = ("title", "employer__username")


@admin.register(WorkRoom)
class WorkRoomAdmin(admin.ModelAdmin):
    list_display = ("id", "request", "workshop", "employer", "worker", "status", "last_message_at")
    list_filter = ("status",)
    search_fields = ("employer__username", "worker__username")


@admin.register(RoomMember)
class RoomMemberAdmin(admin.ModelAdmin):
    list_display = ("id", "room", "user", "last_read_message_id", "updated_at")


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ("id", "room", "sender", "kind", "created_at")
    list_filter = ("kind",)
    search_fields = ("body",)
