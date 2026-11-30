from django.urls import path

from apps.profiles.views import (
    CredentialDeleteView,
    CredentialListCreateView,
    MeProfileView,
    MeView,
    PortfolioDeleteView,
    PortfolioListCreateView,
    RoleSelectView,
    SkillCategoryListView,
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
    path("skills/", SkillCategoryListView.as_view(), name="skill-categories"),
]
