from django.contrib import admin

from apps.develop.models import DevelopDeployment, DevelopMessage, DevelopWorkspace


@admin.register(DevelopWorkspace)
class DevelopWorkspaceAdmin(admin.ModelAdmin):
    list_display = ("slug", "status", "preview_healthy", "agy_conversation_id", "updated_at")
    readonly_fields = ("created_at", "updated_at")


@admin.register(DevelopMessage)
class DevelopMessageAdmin(admin.ModelAdmin):
    list_display = ("id", "workspace", "role", "status", "author", "created_at")
    list_filter = ("role", "status")


@admin.register(DevelopDeployment)
class DevelopDeploymentAdmin(admin.ModelAdmin):
    list_display = ("id", "action", "status", "previous_commit", "target_commit", "triggered_by", "created_at")
    list_filter = ("action", "status")
