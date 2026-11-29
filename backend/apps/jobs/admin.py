from django.contrib import admin

from apps.jobs.models import (
    CategoryMetric,
    JobCategoryConfig,
    JobInvite,
    JobMedia,
    JobRequest,
)


@admin.register(JobCategoryConfig)
class JobCategoryConfigAdmin(admin.ModelAdmin):
    list_display = ("category", "is_active", "sort_order")
    list_filter = ("is_active",)


@admin.register(CategoryMetric)
class CategoryMetricAdmin(admin.ModelAdmin):
    list_display = ("category", "key", "label", "field_type", "is_required", "sort_order")
    list_filter = ("category", "field_type")


@admin.register(JobRequest)
class JobRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "employer", "category", "work_mode", "workers_needed", "status", "created_at")
    list_filter = ("status", "work_mode", "is_urgent", "category")
    search_fields = ("description", "employer__username")


@admin.register(JobMedia)
class JobMediaAdmin(admin.ModelAdmin):
    list_display = ("id", "request", "kind", "size", "created_at")
    list_filter = ("kind",)


@admin.register(JobInvite)
class JobInviteAdmin(admin.ModelAdmin):
    list_display = ("id", "request", "worker", "round", "status", "expires_at", "responded_at")
    list_filter = ("status", "round")
    search_fields = ("worker__username", "request__id")
