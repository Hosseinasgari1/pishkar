from django.urls import path

from apps.profiles.views import (
    CredentialDeleteView,
    CredentialListCreateView,
    HomeFeedView,
    IncomingColleagueRequestListView,
    IncomingCredentialVerificationListView,
    IncomingWorkCaseConfirmationListView,
    MeProfileView,
    MeView,
    PortfolioDeleteView,
    PortfolioListCreateView,
    RespondColleagueRequestView,
    RespondCredentialVerificationView,
    RespondWorkCaseConfirmationView,
    RoleSelectView,
    SkillCategoryListView,
    UnifiedExploreView,
    WorkerColleagueView,
    WorkerFollowView,
    WorkerPublicProfileView,
    WorkerSkillSettingDeleteView,
    WorkerSkillSettingListCreateView,
)

urlpatterns = [
    path("me/", MeView.as_view(), name="me-detail"),
    path("me/role/", RoleSelectView.as_view(), name="me-role"),
    path("me/profile/", MeProfileView.as_view(), name="me-profile"),
    path("me/worker-skills/", WorkerSkillSettingListCreateView.as_view(), name="me-worker-skills"),
    path(
        "me/worker-skills/<int:skill_id>/",
        WorkerSkillSettingDeleteView.as_view(),
        name="me-worker-skill-delete",
    ),
    path("me/portfolio/", PortfolioListCreateView.as_view(), name="me-portfolio"),
    path("me/portfolio/<int:pk>/", PortfolioDeleteView.as_view(), name="me-portfolio-delete"),
    path(
        "me/work-case-confirmations/",
        IncomingWorkCaseConfirmationListView.as_view(),
        name="me-work-case-confirmations",
    ),
    path(
        "me/work-case-confirmations/<int:pk>/respond/",
        RespondWorkCaseConfirmationView.as_view(),
        name="me-work-case-confirmation-respond",
    ),
    path("me/credentials/", CredentialListCreateView.as_view(), name="me-credentials"),
    path(
        "me/credentials/<int:pk>/",
        CredentialDeleteView.as_view(),
        name="me-credential-delete",
    ),
    path(
        "me/credential-verifications/",
        IncomingCredentialVerificationListView.as_view(),
        name="me-credential-verifications",
    ),
    path(
        "me/credential-verifications/<int:pk>/respond/",
        RespondCredentialVerificationView.as_view(),
        name="me-credential-verification-respond",
    ),
    path(
        "profiles/workers/<int:pk>/",
        WorkerPublicProfileView.as_view(),
        name="worker-public-profile",
    ),
    path(
        "profiles/workers/<int:pk>/follow/",
        WorkerFollowView.as_view(),
        name="worker-follow",
    ),
    path(
        "profiles/workers/<int:pk>/colleague/",
        WorkerColleagueView.as_view(),
        name="worker-colleague",
    ),
    path(
        "me/colleague-requests/",
        IncomingColleagueRequestListView.as_view(),
        name="me-colleague-requests",
    ),
    path(
        "me/colleague-requests/<int:pk>/respond/",
        RespondColleagueRequestView.as_view(),
        name="me-colleague-request-respond",
    ),
    path("feed/", HomeFeedView.as_view(), name="home-feed"),
    path("explore/", UnifiedExploreView.as_view(), name="unified-explore"),
    path("skills/", SkillCategoryListView.as_view(), name="skill-categories"),
]
