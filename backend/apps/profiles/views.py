import json

from django.db import transaction
from django.http import QueryDict
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from django.db.models import Prefetch, Q
from apps.accounts.models import User
from apps.accounts.views import build_user_payload
from apps.jobs.models import JobInvite, JobRequest
from apps.jobs.serializers import ExploreJobSerializer
from apps.jobs.services.matching import match_open_requests_for_worker
from apps.jobs.views import _worker_skill_context
from apps.profiles.models import (
    ColleagueCollaborationOffer,
    ColleagueConnection,
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    UserFollow,
    WorkerCredential,
    WorkerProfile,
    WorkerSkillSetting,
)
from apps.profiles.serializers import (
    ColleagueCollaborationOfferSerializer,
    IncomingColleagueRequestSerializer,
    IncomingEndorsementSerializer,
    IncomingWorkCaseConfirmationSerializer,
    MePatchSerializer,
    PortfolioItemCreateSerializer,
    PortfolioItemSerializer,
    ProfileUpdateSerializer,
    RoleSelectSerializer,
    SkillCategoryTreeSerializer,
    WorkerCredentialCreateSerializer,
    WorkerCredentialSerializer,
    WorkerSkillSettingSerializer,
    WorkerSkillSettingUpsertSerializer,
    _get_colleague_ids,
    _get_colleague_relation,
    _get_colleague_status_map,
    build_profile_payload,
    build_public_worker_payload,
    serialize_feed_showcase_item,
    serialize_public_creator,
    sync_worker_profile_from_settings,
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
            "legal_national_id": normalized_data.get(
                "legal_national_id", profile.legal_national_id
            ),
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
            if "legal_national_id" in validated and validated["legal_national_id"] is not None:
                profile.legal_national_id = validated["legal_national_id"]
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


class WorkerSkillSettingListCreateView(APIView):
    """Add or update a single worker skill with its per-skill work modes & optional location."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        worker_profile, _ = WorkerProfile.objects.get_or_create(user=request.user)
        settings_qs = WorkerSkillSetting.objects.filter(
            worker_profile=worker_profile
        ).select_related("skill", "skill__parent")
        return Response(
            WorkerSkillSettingSerializer(settings_qs, many=True).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        if not request.user.is_phone_verified:
            return Response(
                {"detail": "ابتدا شماره موبایل خود را تایید کنید."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = WorkerSkillSettingUpsertSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data
        skill = validated["skill_obj"]
        modes = validated["work_modes"]
        location = validated.get("location")

        with transaction.atomic():
            worker_profile, _ = WorkerProfile.objects.get_or_create(user=request.user)
            WorkerSkillSetting.objects.update_or_create(
                worker_profile=worker_profile,
                skill=skill,
                defaults={
                    "work_modes": modes,
                    "latitude": location["lat"] if location is not None else None,
                    "longitude": location["lng"] if location is not None else None,
                },
            )
            sync_worker_profile_from_settings(worker_profile)

        match_open_requests_for_worker(request.user)
        return Response(
            build_profile_payload(request.user, request=request),
            status=status.HTTP_200_OK,
        )


class WorkerSkillSettingDeleteView(APIView):
    """Remove a single configured skill from a worker's profile."""

    permission_classes = [IsAuthenticated]

    def delete(self, request, skill_id: int):
        worker_profile, _ = WorkerProfile.objects.get_or_create(user=request.user)
        deleted_count, _ = WorkerSkillSetting.objects.filter(
            worker_profile=worker_profile,
            skill_id=skill_id,
        ).delete()
        if not deleted_count:
            worker_profile.skills.remove(skill_id)
        sync_worker_profile_from_settings(worker_profile)
        return Response(
            build_profile_payload(request.user, request=request),
            status=status.HTTP_200_OK,
        )


class PortfolioListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        items = PortfolioItem.objects.filter(user=request.user).select_related(
            "skill", "employer", "employer__profile"
        )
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
        serializer = PortfolioItemCreateSerializer(
            data=request.data,
            context={"request": request},
        )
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
        if item.video:
            item.video.delete(save=False)
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class IncomingWorkCaseConfirmationListView(APIView):
    """List work cases tagging the current user as the employer."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            PortfolioItem.objects.filter(
                employer=request.user,
                kind=PortfolioItem.Kind.PORTFOLIO,
            )
            .exclude(employer_confirmation_status=PortfolioItem.EmployerConfirmationStatus.NONE)
            .select_related("user", "user__profile", "skill")
            .order_by("-created_at", "-id")
        )
        items = list(qs)
        pending_count = sum(
            1
            for item in items
            if item.employer_confirmation_status == PortfolioItem.EmployerConfirmationStatus.PENDING
        )
        return Response(
            {
                "pending_count": pending_count,
                "results": IncomingWorkCaseConfirmationSerializer(
                    items, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_200_OK,
        )


class RespondWorkCaseConfirmationView(APIView):
    """Approve or reject a worker's claim that the current user was the employer."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        decision = (request.data.get("decision") or "").strip().lower()
        if decision not in {"approve", "reject"}:
            return Response(
                {"detail": "مقدار decision باید approve یا reject باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            item = get_object_or_404(
                PortfolioItem.objects.select_for_update().select_related(
                    "user", "user__profile", "skill"
                ),
                pk=pk,
                employer=request.user,
                kind=PortfolioItem.Kind.PORTFOLIO,
            )
            if (
                item.employer_confirmation_status
                != PortfolioItem.EmployerConfirmationStatus.PENDING
            ):
                return Response(
                    {"detail": "به این درخواست تایید قبلاً پاسخ داده شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            item.employer_confirmation_status = (
                PortfolioItem.EmployerConfirmationStatus.VERIFIED
                if decision == "approve"
                else PortfolioItem.EmployerConfirmationStatus.REJECTED
            )
            item.employer_responded_at = timezone.now()
            item.save(update_fields=["employer_confirmation_status", "employer_responded_at"])

        return Response(
            IncomingWorkCaseConfirmationSerializer(item, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class CredentialListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        items = WorkerCredential.objects.filter(user=request.user).select_related(
            "skill", "endorser", "endorser__profile"
        )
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
        serializer = WorkerCredentialCreateSerializer(
            data=request.data,
            context={"request": request},
        )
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


class IncomingCredentialVerificationListView(APIView):
    """List peer endorsement requests sent to the current worker."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            WorkerCredential.objects.filter(
                endorser=request.user,
                credential_type=WorkerCredential.CredentialType.PEER_ENDORSEMENT,
            )
            .select_related("user", "user__profile", "skill")
            .order_by("-created_at", "-id")
        )
        items = list(qs)
        pending_count = sum(
            1 for item in items if item.verification_status == WorkerCredential.VerificationStatus.PENDING
        )
        return Response(
            {
                "pending_count": pending_count,
                "results": IncomingEndorsementSerializer(
                    items, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_200_OK,
        )


class RespondCredentialVerificationView(APIView):
    """Approve or reject a peer skill endorsement request."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        decision = (request.data.get("decision") or "").strip().lower()
        if decision not in {"approve", "reject"}:
            return Response(
                {"detail": "مقدار decision باید approve یا reject باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            item = get_object_or_404(
                WorkerCredential.objects.select_for_update().select_related(
                    "user", "user__profile", "skill"
                ),
                pk=pk,
                endorser=request.user,
                credential_type=WorkerCredential.CredentialType.PEER_ENDORSEMENT,
            )
            if item.verification_status != WorkerCredential.VerificationStatus.PENDING:
                return Response(
                    {"detail": "به این درخواست تایید قبلاً پاسخ داده شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            item.verification_status = (
                WorkerCredential.VerificationStatus.VERIFIED
                if decision == "approve"
                else WorkerCredential.VerificationStatus.REJECTED
            )
            item.responded_at = timezone.now()
            item.save(update_fields=["verification_status", "responded_at"])

        return Response(
            IncomingEndorsementSerializer(item, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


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


def _user_interest_skill_ids(user) -> tuple[set[int], set[int]]:
    """Return (expanded_skill_ids, worker_skill_ids) combining worker skills, job history, and follows."""
    worker_skill_ids, _ = _worker_skill_context(user)
    interest_ids = set(worker_skill_ids)

    past_employer_skills = JobRequest.objects.filter(employer=user).values_list(
        "category_id", "category__parent_id"
    )
    for skill_id, parent_id in past_employer_skills:
        if skill_id:
            interest_ids.add(skill_id)
        if parent_id:
            interest_ids.add(parent_id)

    followed_skill_ids = WorkerProfile.objects.filter(
        user_id__in=UserFollow.objects.filter(follower=user).values_list("following_id", flat=True)
    ).values_list("skills__id", flat=True)
    for skill_id in followed_skill_ids:
        if skill_id:
            interest_ids.add(skill_id)

    return interest_ids, worker_skill_ids


def _serialize_explore_jobs(jobs: list[JobRequest], user, worker_skill_ids: set[int], request) -> list[dict]:
    if not jobs:
        return []
    invites_map = {
        inv.request_id: inv
        for inv in JobInvite.objects.filter(worker=user, request__in=jobs)
    }
    return list(
        ExploreJobSerializer(
            jobs,
            many=True,
            context={
                "request": request,
                "worker_skill_ids": worker_skill_ids,
                "invites_by_request": invites_map,
            },
        ).data
    )


class WorkerFollowView(APIView):
    """Follow or unfollow another platform member."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        if request.user.id == pk:
            return Response(
                {"detail": "امکان دنبال کردن خودتان وجود ندارد."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target = get_object_or_404(
            User, pk=pk, is_active=True, is_phone_verified=True
        )
        UserFollow.objects.get_or_create(follower=request.user, following=target)
        return Response(
            {
                "is_following": True,
                "followers_count": UserFollow.objects.filter(following=target).count(),
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request, pk: int):
        target = get_object_or_404(
            User, pk=pk, is_active=True, is_phone_verified=True
        )
        UserFollow.objects.filter(follower=request.user, following=target).delete()
        return Response(
            {
                "is_following": False,
                "followers_count": UserFollow.objects.filter(following=target).count(),
            },
            status=status.HTTP_200_OK,
        )


class WorkerColleagueView(APIView):
    """Send/accept or remove a specialized colleague connection with another member."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        if request.user.id == pk:
            return Response(
                {"detail": "امکان ثبت درخواست همکاری برای خودتان وجود ندارد."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target = get_object_or_404(User, pk=pk, is_active=True, is_phone_verified=True)

        with transaction.atomic():
            # If the target already sent us a pending colleague request, accept it mutually!
            reverse_pending = (
                ColleagueConnection.objects.select_for_update()
                .filter(
                    requester=target,
                    recipient=request.user,
                    status=ColleagueConnection.Status.PENDING,
                )
                .first()
            )
            if reverse_pending is not None:
                reverse_pending.status = ColleagueConnection.Status.ACCEPTED
                reverse_pending.responded_at = timezone.now()
                reverse_pending.save(update_fields=["status", "responded_at"])
            else:
                already_accepted = ColleagueConnection.objects.filter(
                    status=ColleagueConnection.Status.ACCEPTED
                ).filter(
                    Q(requester=request.user, recipient=target)
                    | Q(requester=target, recipient=request.user)
                ).exists()
                if not already_accepted:
                    conn, created = ColleagueConnection.objects.get_or_create(
                        requester=request.user,
                        recipient=target,
                        defaults={"status": ColleagueConnection.Status.PENDING},
                    )
                    if not created and conn.status == ColleagueConnection.Status.REJECTED:
                        conn.status = ColleagueConnection.Status.PENDING
                        conn.responded_at = None
                        conn.save(update_fields=["status", "responded_at"])

        colleague_status, colleague_request_id = _get_colleague_relation(request.user, target)
        return Response(
            {
                "colleague_status": colleague_status,
                "colleague_request_id": colleague_request_id,
                "colleagues_count": len(_get_colleague_ids(target)),
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request, pk: int):
        target = get_object_or_404(User, pk=pk, is_active=True, is_phone_verified=True)
        ColleagueConnection.objects.filter(
            Q(
                requester=request.user,
                recipient=target,
                status__in=[
                    ColleagueConnection.Status.PENDING,
                    ColleagueConnection.Status.ACCEPTED,
                ],
            )
            | Q(
                requester=target,
                recipient=request.user,
                status=ColleagueConnection.Status.ACCEPTED,
            )
        ).delete()
        return Response(
            {
                "colleague_status": "none",
                "colleague_request_id": None,
                "colleagues_count": len(_get_colleague_ids(target)),
            },
            status=status.HTTP_200_OK,
        )


class IncomingColleagueRequestListView(APIView):
    """List specialized colleague requests sent to the current member."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            ColleagueConnection.objects.filter(recipient=request.user)
            .select_related("requester", "requester__profile", "requester__worker_profile")
            .prefetch_related("requester__worker_profile__skills")
            .order_by("-created_at", "-id")
        )
        items = list(qs)
        pending_count = sum(
            1 for item in items if item.status == ColleagueConnection.Status.PENDING
        )
        return Response(
            {
                "pending_count": pending_count,
                "results": IncomingColleagueRequestSerializer(
                    items, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_200_OK,
        )


class RespondColleagueRequestView(APIView):
    """Accept or reject an incoming colleague connection request."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        decision = (request.data.get("decision") or "").strip().lower()
        if decision not in {"approve", "reject"}:
            return Response(
                {"detail": "مقدار decision باید approve یا reject باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            conn = get_object_or_404(
                ColleagueConnection.objects.select_for_update().select_related(
                    "requester", "requester__profile", "requester__worker_profile"
                ),
                pk=pk,
                recipient=request.user,
            )
            if conn.status != ColleagueConnection.Status.PENDING:
                return Response(
                    {"detail": "به این درخواست همکاری قبلاً پاسخ داده شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            conn.status = (
                ColleagueConnection.Status.ACCEPTED
                if decision == "approve"
                else ColleagueConnection.Status.REJECTED
            )
            conn.responded_at = timezone.now()
            conn.save(update_fields=["status", "responded_at"])

        return Response(
            IncomingColleagueRequestSerializer(conn, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


def _build_network_payload(target_user: User, viewer: User | None, request) -> dict:
    follower_ids = list(
        UserFollow.objects.filter(following=target_user).values_list("follower_id", flat=True)
    )
    following_ids = list(
        UserFollow.objects.filter(follower=target_user).values_list("following_id", flat=True)
    )
    colleague_ids = list(_get_colleague_ids(target_user))

    all_ids = set(follower_ids) | set(following_ids) | set(colleague_ids)
    users_by_id = (
        User.objects.filter(id__in=all_ids, is_active=True, is_phone_verified=True)
        .select_related("profile", "worker_profile")
        .prefetch_related("worker_profile__skills__parent")
        .in_bulk()
    )

    viewer_following_ids = (
        set(
            UserFollow.objects.filter(
                follower=viewer, following_id__in=all_ids
            ).values_list("following_id", flat=True)
        )
        if viewer is not None and viewer.is_authenticated
        else set()
    )
    viewer_colleague_map = _get_colleague_status_map(viewer, all_ids)

    def _serialize_list(ordered_ids: list[int]) -> list[dict]:
        items: list[dict] = []
        for uid in ordered_ids:
            u = users_by_id.get(uid)
            if u is None:
                continue
            items.append(
                serialize_public_creator(
                    u,
                    following_ids=viewer_following_ids,
                    colleague_status_map=viewer_colleague_map,
                    request=request,
                )
            )
        return items

    return {
        "followers": _serialize_list(follower_ids),
        "following": _serialize_list(following_ids),
        "colleagues": _serialize_list(colleague_ids),
    }


class MeNetworkView(APIView):
    """List current user's followers, following, and mutual colleagues."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            _build_network_payload(request.user, request.user, request),
            status=status.HTTP_200_OK,
        )


class WorkerNetworkView(APIView):
    """List another profile's public followers, following, and colleagues."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pk: int):
        target = get_object_or_404(User, pk=pk, is_active=True, is_phone_verified=True)
        return Response(
            _build_network_payload(target, request.user, request),
            status=status.HTTP_200_OK,
        )


class ColleagueOfferListCreateView(APIView):
    """List and send specialized job referrals / collaboration offers between colleagues."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            ColleagueCollaborationOffer.objects.filter(
                Q(sender=request.user) | Q(recipient=request.user)
            )
            .select_related(
                "sender",
                "sender__profile",
                "recipient",
                "recipient__profile",
                "job_request",
                "job_request__category",
            )
            .order_by("-created_at", "-id")
        )
        items = list(qs)
        incoming_pending_count = sum(
            1
            for item in items
            if item.recipient_id == request.user.id
            and item.status == ColleagueCollaborationOffer.Status.PENDING
        )
        return Response(
            {
                "pending_count": incoming_pending_count,
                "results": ColleagueCollaborationOfferSerializer(
                    items, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        recipient_id_raw = request.data.get("recipient_id")
        try:
            recipient_id = int(recipient_id_raw)
        except (TypeError, ValueError):
            return Response(
                {"detail": "شناسه همکار نامعتبر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if recipient_id == request.user.id:
            return Response(
                {"detail": "امکان ارسال پیشنهاد برای خودتان وجود ندارد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        recipient = get_object_or_404(
            User, pk=recipient_id, is_active=True, is_phone_verified=True
        )
        colleague_ids = _get_colleague_ids(request.user)
        if recipient.id not in colleague_ids:
            return Response(
                {"detail": "ارسال پیشنهاد کاری یا همکاری فقط بین همکاران تاییدشده امکان‌پذیر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        offer_type = (
            request.data.get("offer_type")
            or ColleagueCollaborationOffer.OfferType.TEAM_COLLABORATION
        ).strip()
        if offer_type not in ColleagueCollaborationOffer.OfferType.values:
            return Response(
                {"detail": "نوع پیشنهاد نامعتبر است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        job_request = None
        job_request_id = request.data.get("job_request_id")
        if job_request_id not in (None, "", "null"):
            try:
                job_id = int(job_request_id)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "شناسه درخواست کار نامعتبر است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            job_request = get_object_or_404(
                JobRequest.objects.select_related("category"), pk=job_id
            )

        title = (request.data.get("title") or "").strip()
        if not title and job_request is not None:
            title = f"{job_request.category.name} (#{job_request.id})"
        if not title:
            return Response(
                {"detail": "عنوان پیشنهاد همکاری یا معرفی کار الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        message = (request.data.get("message") or "").strip()

        offer = ColleagueCollaborationOffer.objects.create(
            sender=request.user,
            recipient=recipient,
            offer_type=offer_type,
            job_request=job_request,
            title=title[:160],
            message=message,
        )
        return Response(
            ColleagueCollaborationOfferSerializer(
                offer, context={"request": request}
            ).data,
            status=status.HTTP_201_CREATED,
        )


class RespondColleagueOfferView(APIView):
    """Accept or reject a specialized collaboration offer from a colleague."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        decision = (request.data.get("decision") or "").strip().lower()
        if decision not in {"approve", "reject"}:
            return Response(
                {"detail": "مقدار decision باید approve یا reject باشد."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            offer = get_object_or_404(
                ColleagueCollaborationOffer.objects.select_for_update().select_related(
                    "sender",
                    "sender__profile",
                    "recipient",
                    "recipient__profile",
                ),
                pk=pk,
                recipient=request.user,
            )
            if offer.status != ColleagueCollaborationOffer.Status.PENDING:
                return Response(
                    {"detail": "به این پیشنهاد قبلاً پاسخ داده شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            offer.status = (
                ColleagueCollaborationOffer.Status.ACCEPTED
                if decision == "approve"
                else ColleagueCollaborationOffer.Status.REJECTED
            )
            offer.responded_at = timezone.now()
            offer.save(update_fields=["status", "responded_at"])

        return Response(
            ColleagueCollaborationOfferSerializer(
                offer, context={"request": request}
            ).data,
            status=status.HTTP_200_OK,
        )


class HomeFeedView(APIView):
    """Instagram-style home feed: stories, followed posts, related products & micro-tasks."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        following_ids = set(
            UserFollow.objects.filter(follower=request.user).values_list(
                "following_id", flat=True
            )
        )
        interest_ids, worker_skill_ids = _user_interest_skill_ids(request.user)

        followed_creators_qs = (
            User.objects.filter(
                id__in=following_ids,
                is_active=True,
                is_phone_verified=True,
            )
            .select_related("profile", "worker_profile")
            .prefetch_related("worker_profile__skills__parent")
            .order_by("-id")[:24]
        )
        followed_list = list(followed_creators_qs)
        suggested_qs = (
            User.objects.filter(is_active=True, is_phone_verified=True)
            .exclude(id=request.user.id)
            .exclude(id__in=following_ids)
            .filter(
                Q(worker_profile__isnull=False)
                | Q(portfolio_items__isnull=False)
                | Q(profile__is_completed=True)
            )
            .select_related("profile", "worker_profile")
            .prefetch_related("worker_profile__skills__parent")
            .distinct()
            .order_by("-id")[:12]
        )
        suggested_list = list(suggested_qs)
        colleague_status_map = _get_colleague_status_map(
            request.user,
            [u.id for u in suggested_list] + [u.id for u in followed_list],
        )
        stories = [
            serialize_public_creator(
                creator,
                following_ids=following_ids,
                colleague_status_map=colleague_status_map,
                request=request,
            )
            for creator in followed_list
        ]

        suggested_creators = [
            serialize_public_creator(
                creator,
                following_ids=following_ids,
                colleague_status_map=colleague_status_map,
                request=request,
            )
            for creator in suggested_list
        ]

        followed_posts_qs = (
            PortfolioItem.objects.filter(
                user_id__in=following_ids,
                kind=PortfolioItem.Kind.PORTFOLIO,
                user__is_active=True,
                user__is_phone_verified=True,
            )
            .select_related("user__profile", "user__worker_profile")
            .prefetch_related("user__worker_profile__skills__parent")
            .order_by("-created_at", "-id")[:24]
        )
        posts = [
            serialize_feed_showcase_item(
                item, following_ids=following_ids, request=request
            )
            for item in followed_posts_qs
        ]

        discover_posts: list[dict] = []
        if len(posts) < 6:
            discover_qs = (
                PortfolioItem.objects.filter(
                    kind=PortfolioItem.Kind.PORTFOLIO,
                    user__is_active=True,
                    user__is_phone_verified=True,
                )
                .exclude(user=request.user)
                .exclude(user_id__in=following_ids)
                .select_related("user__profile", "user__worker_profile")
                .prefetch_related("user__worker_profile__skills__parent")
                .order_by("-created_at", "-id")[:12]
            )
            discover_posts = [
                serialize_feed_showcase_item(
                    item, following_ids=following_ids, request=request
                )
                for item in discover_qs
            ]

        products_qs = list(
            PortfolioItem.objects.filter(
                kind=PortfolioItem.Kind.PRODUCT,
                user__is_active=True,
                user__is_phone_verified=True,
            )
            .exclude(user=request.user)
            .select_related("user__profile", "user__worker_profile")
            .prefetch_related("user__worker_profile__skills__parent")
            .order_by("-created_at", "-id")[:48]
        )
        products_qs.sort(
            key=lambda p: (
                1
                if (
                    p.user_id in following_ids
                    or (
                        hasattr(p.user, "worker_profile")
                        and any(
                            s.id in interest_ids
                            for s in p.user.worker_profile.skills.all()
                        )
                    )
                )
                else 0,
                p.created_at.timestamp(),
            ),
            reverse=True,
        )
        related_products = [
            serialize_feed_showcase_item(
                item, following_ids=following_ids, request=request
            )
            for item in products_qs[:16]
        ]

        open_jobs_qs = list(
            JobRequest.objects.filter(status=JobRequest.Status.SEARCHING)
            .exclude(employer=request.user)
            .select_related("category", "category__parent")
            .prefetch_related("media")
            .order_by("-created_at", "-id")[:48]
        )
        open_jobs_qs.sort(
            key=lambda j: (
                1
                if (j.category_id in interest_ids or j.category.parent_id in interest_ids)
                else 0,
                j.created_at.timestamp(),
            ),
            reverse=True,
        )
        related_jobs = _serialize_explore_jobs(
            open_jobs_qs[:16], request.user, worker_skill_ids, request
        )

        return Response(
            {
                "stories": stories,
                "suggested_creators": suggested_creators,
                "posts": posts,
                "discover_posts": discover_posts,
                "related_products": related_products,
                "related_jobs": related_jobs,
                "following_count": len(following_ids),
            },
            status=status.HTTP_200_OK,
        )


class UnifiedExploreView(APIView):
    """Unified Instagram-style Explorer endpoint for portfolio items, products, jobs & creators."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        tab = (request.query_params.get("tab") or "all").strip().lower()
        limit = 24 if tab == "all" else 36

        following_ids = set(
            UserFollow.objects.filter(follower=request.user).values_list(
                "following_id", flat=True
            )
        )
        _, worker_skill_ids = _worker_skill_context(request.user)

        portfolio_items: list[dict] = []
        products: list[dict] = []
        jobs: list[dict] = []
        creators: list[dict] = []

        if tab in {"all", "portfolio"}:
            qs = (
                PortfolioItem.objects.filter(
                    kind=PortfolioItem.Kind.PORTFOLIO,
                    user__is_active=True,
                    user__is_phone_verified=True,
                )
                .select_related("user__profile", "user__worker_profile")
                .prefetch_related("user__worker_profile__skills__parent")
                .order_by("-created_at", "-id")
            )
            if q:
                qs = qs.filter(
                    Q(title__icontains=q)
                    | Q(user__profile__full_name__icontains=q)
                    | Q(user__profile__headline__icontains=q)
                    | Q(user__worker_profile__skills__name__icontains=q)
                ).distinct()
            portfolio_items = [
                serialize_feed_showcase_item(
                    item, following_ids=following_ids, request=request
                )
                for item in qs[:limit]
            ]

        if tab in {"all", "products"}:
            qs = (
                PortfolioItem.objects.filter(
                    kind=PortfolioItem.Kind.PRODUCT,
                    user__is_active=True,
                    user__is_phone_verified=True,
                )
                .select_related("user__profile", "user__worker_profile")
                .prefetch_related("user__worker_profile__skills__parent")
                .order_by("-created_at", "-id")
            )
            if q:
                qs = qs.filter(
                    Q(title__icontains=q)
                    | Q(user__profile__full_name__icontains=q)
                    | Q(user__profile__headline__icontains=q)
                    | Q(user__worker_profile__skills__name__icontains=q)
                ).distinct()
            products = [
                serialize_feed_showcase_item(
                    item, following_ids=following_ids, request=request
                )
                for item in qs[:limit]
            ]

        if tab in {"all", "jobs"}:
            qs = (
                JobRequest.objects.filter(status=JobRequest.Status.SEARCHING)
                .exclude(employer=request.user)
                .select_related("category", "category__parent")
                .prefetch_related("media")
                .order_by("-created_at", "-id")
            )
            if q:
                qs = qs.filter(
                    Q(description__icontains=q)
                    | Q(category__name__icontains=q)
                    | Q(category__parent__name__icontains=q)
                    | Q(address__icontains=q)
                ).distinct()
            jobs = _serialize_explore_jobs(
                list(qs[:limit]), request.user, worker_skill_ids, request
            )

        if tab in {"all", "creators"}:
            qs = (
                User.objects.filter(is_active=True, is_phone_verified=True)
                .exclude(id=request.user.id)
                .filter(
                    Q(worker_profile__isnull=False)
                    | Q(portfolio_items__isnull=False)
                    | Q(profile__is_completed=True)
                )
                .select_related("profile", "worker_profile")
                .prefetch_related("worker_profile__skills__parent")
                .distinct()
                .order_by("-id")
            )
            if q:
                qs = qs.filter(
                    Q(profile__full_name__icontains=q)
                    | Q(profile__headline__icontains=q)
                    | Q(profile__bio__icontains=q)
                    | Q(worker_profile__skills__name__icontains=q)
                ).distinct()
            creator_list = list(qs[:limit])
            creator_colleague_map = _get_colleague_status_map(
                request.user, [u.id for u in creator_list]
            )
            creators = [
                serialize_public_creator(
                    creator,
                    following_ids=following_ids,
                    colleague_status_map=creator_colleague_map,
                    request=request,
                )
                for creator in creator_list
            ]

        return Response(
            {
                "query": q,
                "tab": tab,
                "portfolio_items": portfolio_items,
                "products": products,
                "jobs": jobs,
                "creators": creators,
            },
            status=status.HTTP_200_OK,
        )
