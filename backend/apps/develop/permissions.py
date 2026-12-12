from rest_framework.permissions import BasePermission


class IsDevelopStaffUser(BasePermission):
    """Allow access only to authenticated staff or superuser accounts."""

    message = "دسترسی به بخش توسعه فقط برای مدیران سیستم (staff) مجاز است."

    def has_permission(self, request, view) -> bool:
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated and (user.is_staff or user.is_superuser))
