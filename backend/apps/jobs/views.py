from django.db import transaction
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.jobs.media import (
    MAX_IMAGES_PER_REQUEST,
    MAX_VIDEOS_PER_REQUEST,
    validate_uploaded_media,
)
from apps.jobs.models import JobInvite, JobMedia, JobRequest
from apps.jobs.permissions import IsEmployer, IsWorker
from apps.jobs.serializers import (
    EmployerJobRequestSerializer,
    ExploreJobSerializer,
    JobCategorySerializer,
    JobMediaSerializer,
    JobRequestWriteSerializer,
    SelectWorkersSerializer,
    WorkerInviteSerializer,
)
from apps.jobs.services.matching import (
    InviteExpiredError,
    JobWorkflowError,
    accept_invite,
    apply_to_job,
    cancel_job_request,
    expire_stale_invites,
    reject_all_candidates,
    reject_invite,
    select_workers,
    start_job_search,
)
from apps.profiles.models import SkillCategory, WorkerProfile


def _employer_request_queryset():
    return (
        JobRequest.objects.select_related(
            "category",
            "target_worker",
            "target_worker__profile",
        )
        .prefetch_related(
            "media",
            Prefetch(
                "invites",
                queryset=JobInvite.objects.select_related(
                    "worker",
                    "worker__profile",
                    "worker__worker_profile",
                ).prefetch_related(
                    "worker__worker_profile__skills",
                    "worker__portfolio_items",
                    "worker__credentials",
                ),
            ),
        )
    )


def _worker_invite_queryset():
    return JobInvite.objects.select_related(
        "request",
        "request__category",
    ).prefetch_related("request__media")


class JobCategoryListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        categories = (
            SkillCategory.objects.filter(job_config__is_active=True)
            .prefetch_related("metrics")
            .order_by("job_config__sort_order", "id")
        )
        serializer = JobCategorySerializer(categories, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class JobRequestListCreateView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request):
        expire_stale_invites()
        requests_qs = _employer_request_queryset().filter(employer=request.user)
        serializer = EmployerJobRequestSerializer(
            requests_qs,
            many=True,
            context={"request": request},
        )
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = JobRequestWriteSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        job_request = JobRequest.objects.create(
            employer=request.user,
            status=JobRequest.Status.DRAFT,
            **serializer.validated_data,
        )
        fresh = _employer_request_queryset().get(pk=job_request.pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class JobRequestDetailView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request, pk: int):
        expire_stale_invites()
        job_request = get_object_or_404(
            _employer_request_queryset(),
            pk=pk,
            employer=request.user,
        )
        return Response(
            EmployerJobRequestSerializer(job_request, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def patch(self, request, pk: int):
        with transaction.atomic():
            job_request = get_object_or_404(
                JobRequest.objects.select_for_update(),
                pk=pk,
                employer=request.user,
            )
            if job_request.status != JobRequest.Status.DRAFT:
                return Response(
                    {"detail": "پس از شروع جستجو امکان ویرایش درخواست وجود ندارد."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            serializer = JobRequestWriteSerializer(
                job_request,
                data=request.data,
                partial=True,
                context={"request": request},
            )
            serializer.is_valid(raise_exception=True)
            for attr, val in serializer.validated_data.items():
                setattr(job_request, attr, val)
            job_request.save()

        fresh = _employer_request_queryset().get(pk=pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class JobMediaUploadView(APIView):
    permission_classes = [IsEmployer]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk: int):
        uploaded_file = request.FILES.get("file")
        if uploaded_file is None:
            return Response(
                {"detail": "فایلی برای آپلود ارسال نشده است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        requested_kind = request.data.get("kind")
        validated = validate_uploaded_media(uploaded_file, requested_kind=requested_kind)

        with transaction.atomic():
            job_request = get_object_or_404(
                JobRequest.objects.select_for_update(),
                pk=pk,
                employer=request.user,
            )
            if job_request.status != JobRequest.Status.DRAFT:
                return Response(
                    {"detail": "امکان افزودن مدیا فقط در حالت پیش‌نویس وجود دارد."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if validated.kind == JobMedia.Kind.IMAGE:
                image_count = JobMedia.objects.filter(
                    request=job_request,
                    kind=JobMedia.Kind.IMAGE,
                ).count()
                if image_count >= MAX_IMAGES_PER_REQUEST:
                    return Response(
                        {"detail": f"حداکثر {MAX_IMAGES_PER_REQUEST} تصویر برای هر درخواست مجاز است."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            elif validated.kind == JobMedia.Kind.VIDEO:
                video_count = JobMedia.objects.filter(
                    request=job_request,
                    kind=JobMedia.Kind.VIDEO,
                ).count()
                if video_count >= MAX_VIDEOS_PER_REQUEST:
                    return Response(
                        {"detail": f"حداکثر {MAX_VIDEOS_PER_REQUEST} ویدیو برای هر درخواست مجاز است."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            # Force canonical extension derived from magic bytes so upload_to creates safe UUID filenames.
            uploaded_file.name = f"media.{validated.extension}"
            media = JobMedia.objects.create(
                request=job_request,
                file=uploaded_file,
                kind=validated.kind,
                size=validated.size,
            )

        return Response(
            JobMediaSerializer(media, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class JobMediaDeleteView(APIView):
    permission_classes = [IsEmployer]

    def delete(self, request, pk: int, mid: int):
        with transaction.atomic():
            job_request = get_object_or_404(
                JobRequest.objects.select_for_update(),
                pk=pk,
                employer=request.user,
            )
            if job_request.status != JobRequest.Status.DRAFT:
                return Response(
                    {"detail": "امکان حذف مدیا فقط در حالت پیش‌نویس وجود دارد."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            media = get_object_or_404(JobMedia, pk=mid, request=job_request)
            if media.file:
                media.file.delete(save=False)
            media.delete()

        return Response(status=status.HTTP_204_NO_CONTENT)


class JobRequestSearchView(APIView):
    permission_classes = [IsEmployer]

    def post(self, request, pk: int):
        try:
            start_job_search(pk, request.user)
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _employer_request_queryset().get(pk=pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class JobRequestSelectView(APIView):
    permission_classes = [IsEmployer]

    def post(self, request, pk: int):
        serializer = SelectWorkersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            select_workers(pk, request.user, serializer.validated_data["worker_ids"])
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _employer_request_queryset().get(pk=pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class JobRequestRejectAllView(APIView):
    permission_classes = [IsEmployer]

    def post(self, request, pk: int):
        try:
            reject_all_candidates(pk, request.user)
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _employer_request_queryset().get(pk=pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class JobRequestCancelView(APIView):
    permission_classes = [IsEmployer]

    def post(self, request, pk: int):
        try:
            cancel_job_request(pk, request.user)
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _employer_request_queryset().get(pk=pk)
        return Response(
            EmployerJobRequestSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class WorkerInviteListView(APIView):
    permission_classes = [IsWorker]

    def get(self, request):
        expire_stale_invites()
        invites = list(_worker_invite_queryset().filter(worker=request.user))
        pending = [inv for inv in invites if inv.status == JobInvite.Status.PENDING]
        history = [inv for inv in invites if inv.status != JobInvite.Status.PENDING]

        return Response(
            {
                "pending": WorkerInviteSerializer(
                    pending, many=True, context={"request": request}
                ).data,
                "history": WorkerInviteSerializer(
                    history, many=True, context={"request": request}
                ).data,
                "pending_count": len(pending),
            },
            status=status.HTTP_200_OK,
        )


class WorkerInviteDetailView(APIView):
    permission_classes = [IsWorker]

    def get(self, request, pk: int):
        expire_stale_invites()
        invite = get_object_or_404(
            _worker_invite_queryset(),
            pk=pk,
            worker=request.user,
        )
        return Response(
            WorkerInviteSerializer(invite, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class WorkerInviteAcceptView(APIView):
    permission_classes = [IsWorker]

    def post(self, request, pk: int):
        try:
            invite = accept_invite(pk, request.user)
        except (InviteExpiredError, JobWorkflowError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _worker_invite_queryset().get(pk=invite.pk)
        return Response(
            WorkerInviteSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


def _worker_skill_context(user):
    worker_profile = WorkerProfile.objects.filter(user=user).first()
    if worker_profile is None:
        return set(), False
    skill_ids = set(worker_profile.skills.values_list("id", flat=True))
    completed = bool(skill_ids and worker_profile.work_modes)
    return skill_ids, completed


class ExploreJobsListView(APIView):
    permission_classes = [IsWorker]

    def get(self, request):
        expire_stale_invites()
        worker_skill_ids, worker_completed = _worker_skill_context(request.user)

        qs = (
            JobRequest.objects.filter(
                status=JobRequest.Status.SEARCHING,
                target_worker__isnull=True,
            )
            .exclude(employer=request.user)
            .select_related("category")
            .prefetch_related("media")
        )

        q = request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(description__icontains=q)

        category_id = request.query_params.get("category")
        if category_id and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        work_mode = request.query_params.get("work_mode", "").strip()
        if work_mode:
            qs = qs.filter(work_mode=work_mode)

        urgent = request.query_params.get("urgent", "").strip().lower()
        if urgent in {"1", "true", "yes"}:
            qs = qs.filter(is_urgent=True)

        matched_only = request.query_params.get("matched_only", "").strip().lower()
        if matched_only in {"1", "true", "yes"} and worker_skill_ids:
            qs = qs.filter(category_id__in=worker_skill_ids)

        jobs = list(qs.order_by("-is_urgent", "-created_at"))
        jobs.sort(
            key=lambda j: (
                0 if j.category_id in worker_skill_ids else 1,
                0 if j.is_urgent else 1,
                -j.created_at.timestamp(),
            )
        )

        invites_by_request = {
            inv.request_id: inv
            for inv in JobInvite.objects.filter(worker=request.user, request__in=jobs)
        }

        serializer = ExploreJobSerializer(
            jobs,
            many=True,
            context={
                "request": request,
                "worker_skill_ids": worker_skill_ids,
                "invites_by_request": invites_by_request,
            },
        )
        return Response(
            {
                "worker_profile_completed": worker_completed,
                "results": serializer.data,
            },
            status=status.HTTP_200_OK,
        )


class ExploreJobDetailView(APIView):
    permission_classes = [IsWorker]

    def get(self, request, pk: int):
        expire_stale_invites()
        job_request = get_object_or_404(
            JobRequest.objects.select_related("category").prefetch_related("media"),
            pk=pk,
        )
        if job_request.employer_id == request.user.id:
            return Response(
                {"detail": "این درخواست متعلق به خودتان است."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if (
            job_request.target_worker_id is not None
            and job_request.target_worker_id != request.user.id
        ):
            return Response(
                {"detail": "این سفارش کار اختصاصی است."},
                status=status.HTTP_404_NOT_FOUND,
            )

        existing_invite = JobInvite.objects.filter(
            request=job_request, worker=request.user
        ).first()
        if job_request.status != JobRequest.Status.SEARCHING and existing_invite is None:
            return Response(
                {"detail": "این درخواست کار دیگر فعال نیست."},
                status=status.HTTP_404_NOT_FOUND,
            )

        worker_skill_ids, _ = _worker_skill_context(request.user)
        invites_map = {job_request.id: existing_invite} if existing_invite else {}
        serializer = ExploreJobSerializer(
            job_request,
            context={
                "request": request,
                "worker_skill_ids": worker_skill_ids,
                "invites_by_request": invites_map,
            },
        )
        return Response(serializer.data, status=status.HTTP_200_OK)


class ApplyToJobView(APIView):
    permission_classes = [IsWorker]

    def post(self, request, pk: int):
        try:
            invite = apply_to_job(pk, request.user)
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _worker_invite_queryset().get(pk=invite.pk)
        return Response(
            WorkerInviteSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class WorkerInviteRejectView(APIView):
    permission_classes = [IsWorker]

    def post(self, request, pk: int):
        try:
            invite = reject_invite(pk, request.user)
        except (InviteExpiredError, JobWorkflowError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _worker_invite_queryset().get(pk=invite.pk)
        return Response(
            WorkerInviteSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


def _worker_skill_context(user):
    worker_profile = WorkerProfile.objects.filter(user=user).first()
    if worker_profile is None:
        return set(), False
    skill_ids = set(worker_profile.skills.values_list("id", flat=True))
    completed = bool(skill_ids and worker_profile.work_modes)
    return skill_ids, completed


class ExploreJobsListView(APIView):
    permission_classes = [IsWorker]

    def get(self, request):
        expire_stale_invites()
        worker_skill_ids, worker_completed = _worker_skill_context(request.user)

        qs = (
            JobRequest.objects.filter(
                status=JobRequest.Status.SEARCHING,
                target_worker__isnull=True,
            )
            .exclude(employer=request.user)
            .select_related("category")
            .prefetch_related("media")
        )

        q = request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(description__icontains=q)

        category_id = request.query_params.get("category")
        if category_id and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        work_mode = request.query_params.get("work_mode", "").strip()
        if work_mode:
            qs = qs.filter(work_mode=work_mode)

        urgent = request.query_params.get("urgent", "").strip().lower()
        if urgent in {"1", "true", "yes"}:
            qs = qs.filter(is_urgent=True)

        matched_only = request.query_params.get("matched_only", "").strip().lower()
        if matched_only in {"1", "true", "yes"} and worker_skill_ids:
            qs = qs.filter(category_id__in=worker_skill_ids)

        jobs = list(qs.order_by("-is_urgent", "-created_at"))
        jobs.sort(
            key=lambda j: (
                0 if j.category_id in worker_skill_ids else 1,
                0 if j.is_urgent else 1,
                -j.created_at.timestamp(),
            )
        )

        invites_by_request = {
            inv.request_id: inv
            for inv in JobInvite.objects.filter(worker=request.user, request__in=jobs)
        }

        serializer = ExploreJobSerializer(
            jobs,
            many=True,
            context={
                "request": request,
                "worker_skill_ids": worker_skill_ids,
                "invites_by_request": invites_by_request,
            },
        )
        return Response(
            {
                "worker_profile_completed": worker_completed,
                "results": serializer.data,
            },
            status=status.HTTP_200_OK,
        )


class ExploreJobDetailView(APIView):
    permission_classes = [IsWorker]

    def get(self, request, pk: int):
        expire_stale_invites()
        job_request = get_object_or_404(
            JobRequest.objects.select_related("category").prefetch_related("media"),
            pk=pk,
        )
        if job_request.employer_id == request.user.id:
            return Response(
                {"detail": "این درخواست متعلق به خودتان است."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if (
            job_request.target_worker_id is not None
            and job_request.target_worker_id != request.user.id
        ):
            return Response(
                {"detail": "این سفارش کار اختصاصی است."},
                status=status.HTTP_404_NOT_FOUND,
            )

        existing_invite = JobInvite.objects.filter(
            request=job_request, worker=request.user
        ).first()
        if job_request.status != JobRequest.Status.SEARCHING and existing_invite is None:
            return Response(
                {"detail": "این درخواست کار دیگر فعال نیست."},
                status=status.HTTP_404_NOT_FOUND,
            )

        worker_skill_ids, _ = _worker_skill_context(request.user)
        invites_map = {job_request.id: existing_invite} if existing_invite else {}
        serializer = ExploreJobSerializer(
            job_request,
            context={
                "request": request,
                "worker_skill_ids": worker_skill_ids,
                "invites_by_request": invites_map,
            },
        )
        return Response(serializer.data, status=status.HTTP_200_OK)


class ApplyToJobView(APIView):
    permission_classes = [IsWorker]

    def post(self, request, pk: int):
        try:
            invite = apply_to_job(pk, request.user)
        except JobWorkflowError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        fresh = _worker_invite_queryset().get(pk=invite.pk)
        return Response(
            WorkerInviteSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )
