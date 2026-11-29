from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from apps.accounts.models import PhoneOTP, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("username", "phone", "is_phone_verified", "role", "is_active", "is_staff")
    list_filter = ("role", "is_phone_verified", "is_active", "is_staff")
    search_fields = ("username", "phone")
    fieldsets = BaseUserAdmin.fieldsets + (
        ("پیشکار", {"fields": ("phone", "is_phone_verified", "role")}),
    )
    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ("پیشکار", {"fields": ("phone", "is_phone_verified", "role")}),
    )


@admin.register(PhoneOTP)
class PhoneOTPAdmin(admin.ModelAdmin):
    list_display = ("phone", "purpose", "attempts", "expires_at", "consumed_at", "created_at")
    list_filter = ("purpose",)
    search_fields = ("phone",)
    readonly_fields = ("code_hash", "created_at")
