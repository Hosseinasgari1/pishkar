from rest_framework.permissions import BasePermission


class IsVerifiedProfileUser(BasePermission):
    """Any phone-verified user with a completed base profile can act as both employer and worker."""

    message = "ابتدا شماره موبایل را تایید کرده و پروفایل پایه خود را تکمیل کنید."

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not (user and user.is_authenticated and user.is_phone_verified):
            return False
        profile = getattr(user, "profile", None)
        return bool(profile and profile.is_completed)


IsEmployer = IsVerifiedProfileUser
IsWorker = IsVerifiedProfileUser
