from django.urls import path

from apps.jobs.views import (
    ApplyToJobView,
    ExploreJobDetailView,
    ExploreJobsListView,
    JobCategoryListView,
    JobMediaDeleteView,
    JobMediaUploadView,
    JobRequestCancelView,
    JobRequestDetailView,
    JobRequestListCreateView,
    JobRequestRejectAllView,
    JobRequestSearchView,
    JobRequestSelectView,
    WorkerInviteAcceptView,
    WorkerInviteDetailView,
    WorkerInviteListView,
    WorkerInviteRejectView,
)

urlpatterns = [
    path("categories/", JobCategoryListView.as_view(), name="job-categories"),
    path("requests/", JobRequestListCreateView.as_view(), name="job-request-list-create"),
    path("requests/<int:pk>/", JobRequestDetailView.as_view(), name="job-request-detail"),
    path("requests/<int:pk>/media/", JobMediaUploadView.as_view(), name="job-media-upload"),
    path(
        "requests/<int:pk>/media/<int:mid>/",
        JobMediaDeleteView.as_view(),
        name="job-media-delete",
    ),
    path("requests/<int:pk>/search/", JobRequestSearchView.as_view(), name="job-request-search"),
    path("requests/<int:pk>/select/", JobRequestSelectView.as_view(), name="job-request-select"),
    path(
        "requests/<int:pk>/reject-all/",
        JobRequestRejectAllView.as_view(),
        name="job-request-reject-all",
    ),
    path("requests/<int:pk>/cancel/", JobRequestCancelView.as_view(), name="job-request-cancel"),
    path("jobs/explore/", ExploreJobsListView.as_view(), name="job-explore-list"),
    path("jobs/explore/<int:pk>/", ExploreJobDetailView.as_view(), name="job-explore-detail"),
    path("jobs/<int:pk>/apply/", ApplyToJobView.as_view(), name="job-apply"),
    path("invites/", WorkerInviteListView.as_view(), name="worker-invite-list"),
    path("invites/<int:pk>/", WorkerInviteDetailView.as_view(), name="worker-invite-detail"),
    path("invites/<int:pk>/accept/", WorkerInviteAcceptView.as_view(), name="worker-invite-accept"),
    path("invites/<int:pk>/reject/", WorkerInviteRejectView.as_view(), name="worker-invite-reject"),
]
