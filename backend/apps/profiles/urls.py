from django.urls import path

from apps.profiles.views import (
    CredentialDeleteView,
    CredentialListCreateView,
    HomeFeedView,
    MeProfileView,
    MeView,
    PortfolioDeleteView,
    PortfolioListCreateView,
    RoleSelectView,
    SkillCategoryListView,
    UnifiedExploreView,
    WorkerFollowView,
    WorkerPublicProfileView,
)

urlpatterns = [
    path("me/", MeView.as_view(), name="me-detail"),
    path("me/role/", RoleSelectView.as_view(), name="me-role"),
    path("me/profile/", MeProfileView.as_view(), name="me-profile"),
    path("me/portfolio/", PortfolioListCreateView.as_view(), name="me-portfolio"),
    path("me/portfolio/<int:pk>/", PortfolioDeleteView.as_view(), name="me-portfolio-delete"),
    path("me/credentials/", CredentialListCreateView.as_view(), name="me-credentials"),
    path(
        "me/credentials/<int:pk>/",
        CredentialDeleteView.as_view(),
        name="me-credential-delete",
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
    path("feed/", HomeFeedView.as_view(), name="home-feed"),
    path("explore/", UnifiedExploreView.as_view(), name="unified-explore"),
    path("skills/", SkillCategoryListView.as_view(), name="skill-categories"),
]
