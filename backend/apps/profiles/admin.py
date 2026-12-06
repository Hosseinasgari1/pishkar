from django.contrib import admin

from apps.profiles.models import (
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    UserFollow,
    WorkerCredential,
    WorkerProfile,
    WorkerSkillSetting,
)


@admin.register(SkillCategory)
class SkillCategoryAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "parent", "supports_remote", "supports_worker_location")
    list_filter = ("parent", "supports_remote", "supports_worker_location")
    list_editable = ("supports_remote", "supports_worker_location")
    search_fields = ("name",)


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "person_type",
        "full_name",
        "national_code",
        "legal_national_id",
        "city",
        "is_completed",
    )
    list_filter = ("person_type", "is_completed", "city")
    search_fields = ("user__username", "full_name", "national_code", "legal_national_id", "city")


@admin.register(WorkerProfile)
class WorkerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "work_modes", "latitude", "longitude")
    search_fields = ("user__username",)
    filter_horizontal = ("skills",)


@admin.register(WorkerSkillSetting)
class WorkerSkillSettingAdmin(admin.ModelAdmin):
    list_display = ("id", "worker_profile", "skill", "work_modes", "latitude", "longitude")
    list_filter = ("skill",)
    search_fields = ("worker_profile__user__username", "skill__name")


@admin.register(EmployerProfile)
class EmployerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "company_name")
    search_fields = ("user__username", "company_name")


@admin.register(PortfolioItem)
class PortfolioItemAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "kind", "title", "price", "views_count", "created_at")
    list_filter = ("kind",)
    search_fields = ("user__username", "title")


@admin.register(WorkerCredential)
class WorkerCredentialAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "kind", "title", "organization", "period", "created_at")
    list_filter = ("kind",)
    search_fields = ("user__username", "title", "organization")


@admin.register(UserFollow)
class UserFollowAdmin(admin.ModelAdmin):
    list_display = ("id", "follower", "following", "created_at")
    search_fields = ("follower__username", "following__username")
