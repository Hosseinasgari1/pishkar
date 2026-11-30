import json

from django.db import transaction
from django.http import QueryDict
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.views import build_user_payload
from apps.jobs.services.matching import match_open_requests_for_worker
from apps.profiles.models import (
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    WorkerCredential,
    WorkerProfile,
)
from apps.profiles.serializers import (
    MePatchSerializer,
    PortfolioItemCreateSerializer,
    PortfolioItemSerializer,
    ProfileUpdateSerializer,
    RoleSelectSerializer,
    SkillCategoryTreeSerializer,
    WorkerCredentialCreateSerializer,
    WorkerCredentialSerializer,
    build_profile_payload,
    build_public_worker_payload,
)


def _normalize_profile_request_data(raw_data) -> dict:
    """Normalize both JSON payloads and multipart FormData payloads consistently."""
    if isinstance(raw_data, QueryDict):
        data = {}
        for key in raw_data.keys():
            if key in {"skill_ids", "skills", "work_modes"}:
                values = raw_data.getlist(key)
                if len(values) == 1 and isinstance(values[0], str) and values[0].strip().startswith("["):
                    try:
                        parsed = json.loads(values[0])
                        data[key] = parsed
                        continue
                    except json.JSONDecodeError:
                        pass
                data[key] = values
            elif key == "location":
                val = raw_data.get(key)
                if isinstance(val, str):
                    stripped = val.strip()
                    if not stripped or stripped == "null":
                        data[key] = None
                    else:
                        try:
                            data[key] = json.loads(stripped)
                        except json.JSONDecodeError:
                            data[key] = val
                else:
                    data[key] = val
            else:
                data[key] = raw_data.get(key)
    else:
        data = dict(raw_data)

    if "skills" in data and "skill_ids" not in data:
        data["skill_ids"] = data.pop("skills")
    return data


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        payload = build_user_payload(request.user)
        payload.update(
            {
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "email": request.user.email,
            }
        )
        return Response(payload, status=status.HTTP_200_OK)

    def patch(self, request):
        if "role" in request.data:
            return Response(
                {"detail": "تغییر نقش کاربری از این مسیر مجاز نیست."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = MePatchSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()

        payload = build_user_payload(request.user)
        payload.update(
            {
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "email": request.user.email,
            }
        )
        return Response(payload, status=status.HTTP_200_OK)


class RoleSelectView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if not user.is_phone_verified:
            return Response(
                {"detail": "ابتدا شماره موبایل خود را تایید کنید."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if user.role is not None:
            return Response(
                {"detail": "نقش کاربری قبلاً انتخاب شده و قابل تغییر نیست."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = RoleSelectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = serializer.validated_data["role"]

        with transaction.atomic():
            user.role = role
            user.save(update_fields=["role"])
            if role == User.Role.WORKER:
                WorkerProfile.objects.get_or_create(user=user)
            elif role == User.Role.EMPLOYER:
                EmployerProfile.objects.get_or_create(user=user)

        return Response(
            {
                "detail": "نقش کاربری با موفقیت ثبت شد.",
                "user": build_user_payload(user),
            },
            status=status.HTTP_200_OK,
        )


class MeProfileView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        return Response(
            build_profile_payload(request.user, request=request),
            status=status.HTTP_200_OK,
        )

    def patch(self, request):
        user = request.user
        if not user.is_phone_verified:
            return Response(
                {"detail": "ابتدا شماره موبایل خود را تایید کنید."},
                status=status.HTTP_403_FORBIDDEN,
            )

        normalized_data = _normalize_profile_request_data(request.data)
        profile, _ = Profile.objects.get_or_create(user=user)
        worker_profile, _ = WorkerProfile.objects.get_or_create(user=user)
        employer_profile, _ = EmployerProfile.objects.get_or_create(user=user)

        update_worker = any(
            key in normalized_data for key in ("skill_ids", "work_modes", "location")
        )
        update_employer = "company_name" in normalized_data

        # Allow partial PATCH when keeping existing full_name/national_code/city/worker/employer fields
        merged_data = {
            "full_name": normalized_data.get("full_name", profile.full_name),
            "national_code": normalized_data.get("national_code", profile.national_code),
            "city": normalized_data.get("city", profile.city),
            "headline": normalized_data.get("headline", profile.headline),
            "bio": normalized_data.get("bio", profile.bio),
            "remove_avatar": normalized_data.get("remove_avatar", False),
            "remove_cover": normalized_data.get("remove_cover", False),
        }
        if "avatar" in normalized_data:
            merged_data["avatar"] = normalized_data["avatar"]
        if "cover_image" in normalized_data:
            merged_data["cover_image"] = normalized_data["cover_image"]

        if update_worker:
            merged_data["skill_ids"] = normalized_data.get(
                "skill_ids",
                list(worker_profile.skills.values_list("id", flat=True)),
            )
            merged_data["work_modes"] = normalized_data.get(
                "work_modes",
                worker_profile.work_modes or [],
            )
            if "location" in normalized_data:
                merged_data["location"] = normalized_data["location"]
            elif worker_profile.latitude is not None and worker_profile.longitude is not None:
                merged_data["location"] = {
                    "lat": str(worker_profile.latitude),
                    "lng": str(worker_profile.longitude),
                }

        if update_employer:
            merged_data["company_name"] = normalized_data.get(
                "company_name",
                employer_profile.company_name,
            )

        serializer = ProfileUpdateSerializer(
            data=merged_data,
            context={"user": user, "profile": profile, "update_worker": update_worker},
        )
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        with transaction.atomic():
            profile.full_name = validated["full_name"]
            if "national_code" in validated and validated["national_code"] is not None:
                profile.national_code = validated["national_code"]
            profile.city = validated.get("city", "")
            profile.headline = validated.get("headline", "").strip()
            profile.bio = validated.get("bio", "")
            if validated.get("remove_avatar"):
                if profile.avatar:
                    profile.avatar.delete(save=False)
                profile.avatar = None
            elif "avatar" in validated and validated["avatar"] is not None:
                profile.avatar = validated["avatar"]
            if validated.get("remove_cover"):
                if profile.cover_image:
                    profile.cover_image.delete(save=False)
                profile.cover_image = None
            elif "cover_image" in validated and validated["cover_image"] is not None:
                profile.cover_image = validated["cover_image"]
            profile.is_completed = True
            profile.save()

            if update_worker:
                worker_profile.skills.set(validated["skills_objs"])
                worker_profile.work_modes = validated["work_modes"]
                location = validated.get("location")
                if location is not None:
                    worker_profile.latitude = location["lat"]
                    worker_profile.longitude = location["lng"]
                elif "location" in normalized_data and normalized_data["location"] is None:
                    worker_profile.latitude = None
                    worker_profile.longitude = None
                worker_profile.save()

            if update_employer:
                employer_profile.company_name = validated.get("company_name", "").strip()
                employer_profile.save()

        if update_worker:
            match_open_requests_for_worker(user)

        return Response(
            build_profile_payload(user, request=request),
            status=status.HTTP_200_OK,
        )


class SkillCategoryListView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        roots = SkillCategory.objects.filter(parent__isnull=True).prefetch_related("children")
        serializer = SkillCategoryTreeSerializer(roots, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class PortfolioListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        items = PortfolioItem.objects.filter(user=request.user)
        return Response(
            PortfolioItemSerializer(items, many=True, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        if not request.user.is_phone_verified:
            return Response(
                {"detail": "ابتدا شماره موبایل خود را تایید کنید."},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = PortfolioItemCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = serializer.save(user=request.user)
        return Response(
            PortfolioItemSerializer(item, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class PortfolioDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk: int):
        item = get_object_or_404(PortfolioItem, pk=pk, user=request.user)
        if item.image:
            item.image.delete(save=False)
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CredentialListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        items = WorkerCredential.objects.filter(user=request.user)
        return Response(
            WorkerCredentialSerializer(items, many=True, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        if not request.user.is_phone_verified:
            return Response(
                {"detail": "ابتدا شماره موبایل خود را تایید کنید."},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = WorkerCredentialCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = serializer.save(user=request.user)
        return Response(
            WorkerCredentialSerializer(item, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class CredentialDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk: int):
        item = get_object_or_404(WorkerCredential, pk=pk, user=request.user)
        if item.document_image:
            item.document_image.delete(save=False)
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkerPublicProfileView(APIView):
    """Employer/authenticated showcase view of a worker's full profile without PII/contact info."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pk: int):
        worker = get_object_or_404(
            User.objects.select_related("profile", "worker_profile"),
            pk=pk,
            is_active=True,
            is_phone_verified=True,
        )
        return Response(
            build_public_worker_payload(worker, request=request),
            status=status.HTTP_200_OK,
        )
