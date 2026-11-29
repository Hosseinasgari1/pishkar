from django.urls import path

from apps.profiles.views import (
    MeProfileView,
    MeView,
    PortfolioDeleteView,
    PortfolioListCreateView,
    RoleSelectView,
    SkillCategoryListView,
)

urlpatterns = [
    path("me/", MeView.as_view(), name="me-detail"),
    path("me/role/", RoleSelectView.as_view(), name="me-role"),
    path("me/profile/", MeProfileView.as_view(), name="me-profile"),
    path("me/portfolio/", PortfolioListCreateView.as_view(), name="me-portfolio"),
    path("me/portfolio/<int:pk>/", PortfolioDeleteView.as_view(), name="me-portfolio-delete"),
    path("skills/", SkillCategoryListView.as_view(), name="skill-categories"),
]
