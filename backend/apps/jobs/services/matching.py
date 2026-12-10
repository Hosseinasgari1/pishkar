from contextlib import contextmanager
from datetime import datetime, timedelta, timezone as dt_timezone
import threading

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.db.models import Count, Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone

from apps.jobs.models import JobInvite, JobRequest
from apps.profiles.models import ColleagueConnection, WorkerCredential

User = get_user_model()
_SQLITE_WRITE_LOCK = threading.RLock()


@contextmanager
def _sqlite_write_guard():
    """Serialize write transactions only on SQLite, where FOR UPDATE is a no-op."""
    if connection.vendor == "sqlite":
        with _SQLITE_WRITE_LOCK:
            yield
    else:
        yield


class JobWorkflowError(Exception):
    """Base domain error for job request and invite state transitions."""


class InviteExpiredError(JobWorkflowError):
    """Raised when an invite has already passed its expires_at timestamp."""


def score(worker: User, job_request: JobRequest) -> float:
    """Compute matching score for a worker against a job request.

    Phase 2 uses category match only; later phases can extend this with
    distance, worker rating, and historical completion metrics.
    """
    worker_profile = getattr(worker, "worker_profile", None)
    if worker_profile is None:
        return 0.0
    skill_ids = {skill.id for skill in worker_profile.skills.all()}
    return 1.0 if job_request.category_id in skill_ids else 0.0


def _worker_supports_job_mode(worker: User, job_request: JobRequest) -> bool:
    """Check whether worker's skill-level or legacy work modes match the job request."""
    wp = getattr(worker, "worker_profile", None)
    if wp is None or not wp.work_modes:
        return False

    skill_setting = next(
        (s for s in wp.skill_settings.all() if s.skill_id == job_request.category_id),
        None,
    )
    if skill_setting is None:
        return True

    modes = set(skill_setting.work_modes or [])
    if job_request.work_modes:
        job_modes = set(job_request.work_modes)
    elif job_request.work_mode == JobRequest.WorkMode.BOTH:
        job_modes = {JobRequest.WorkMode.EMPLOYER_GOES, JobRequest.WorkMode.WORKER_COMES}
    else:
        job_modes = {job_request.work_mode}

    if JobRequest.WorkMode.REMOTE in job_modes and "remote" in modes:
        return True
    if JobRequest.WorkMode.WORKER_COMES in job_modes and "employer_location" in modes:
        return True
    if JobRequest.WorkMode.EMPLOYER_GOES in job_modes and "worker_location" in modes:
        return True
    return False


def fill_invites(job_request: JobRequest) -> list[JobInvite]:
    """Ensure up to JOB_INVITE_BATCH_SIZE active (pending+accepted) invites exist.

    Caller should hold a row lock on `job_request` inside `transaction.atomic()`.
    """
    if job_request.status != JobRequest.Status.SEARCHING:
        return []

    batch_size = int(getattr(settings, "JOB_INVITE_BATCH_SIZE", 3))
    ttl_seconds = int(getattr(settings, "JOB_INVITE_TTL_SECONDS", 600))

    if job_request.target_worker_id is not None:
        target = (
            User.objects.filter(
                pk=job_request.target_worker_id,
                is_active=True,
                is_phone_verified=True,
            )
            .exclude(id=job_request.employer_id)
            .exclude(job_invites__request=job_request)
            .first()
        )
        if target is None:
            return []
        expires_at = timezone.now() + timedelta(seconds=ttl_seconds)
        return [
            JobInvite.objects.create(
                request=job_request,
                worker=target,
                round=job_request.current_round,
                status=JobInvite.Status.PENDING,
                expires_at=expires_at,
            )
        ]

    active_count = JobInvite.objects.filter(
        request=job_request,
        status__in=[JobInvite.Status.PENDING, JobInvite.Status.ACCEPTED],
    ).count()

    needed = max(0, batch_size - active_count)
    if needed == 0:
        return []

    now = timezone.now()
    recent_cutoff = now - timedelta(hours=24)

    candidates = list(
        User.objects.filter(
            is_active=True,
            is_phone_verified=True,
            profile__is_completed=True,
            worker_profile__skills=job_request.category,
        )
        .exclude(id=job_request.employer_id)
        .exclude(job_invites__request=job_request)
        .select_related("worker_profile")
        .prefetch_related("worker_profile__skills", "worker_profile__skill_settings")
        .annotate(
            recent_invites_count=Count(
                "job_invites",
                filter=Q(job_invites__created_at__gte=recent_cutoff),
                distinct=True,
            ),
            last_invited_at=Max("job_invites__created_at"),
        )
        .distinct()
    )

    candidates = [w for w in candidates if _worker_supports_job_mode(w, job_request)]

    if not candidates:
        return []

    verified_cred_worker_ids = set(
        WorkerCredential.objects.filter(
            user_id__in=[w.id for w in candidates],
            skill_id=job_request.category_id,
            kind=WorkerCredential.Kind.CERTIFICATE,
            verification_status=WorkerCredential.VerificationStatus.VERIFIED,
        ).values_list("user_id", flat=True)
    )
    colleague_rows = ColleagueConnection.objects.filter(
        status=ColleagueConnection.Status.ACCEPTED
    ).filter(
        Q(requester_id=job_request.employer_id) | Q(recipient_id=job_request.employer_id)
    ).values_list("requester_id", "recipient_id")
    employer_colleague_ids = {
        rec_id if req_id == job_request.employer_id else req_id
        for req_id, rec_id in colleague_rows
    }

    epoch = datetime(1970, 1, 1, tzinfo=dt_timezone.utc)
    candidates.sort(
        key=lambda w: (
            0 if w.id in verified_cred_worker_ids else 1,
            0 if w.id in employer_colleague_ids else 1,
            -score(w, job_request),
            w.recent_invites_count,
            0 if w.last_login is not None else 1,
            w.last_invited_at or epoch,
            w.id,
        )
    )

    chosen = candidates[:needed]
    expires_at = now + timedelta(seconds=ttl_seconds)

    invites = [
        JobInvite(
            request=job_request,
            worker=worker,
            round=job_request.current_round,
            status=JobInvite.Status.PENDING,
            expires_at=expires_at,
        )
        for worker in chosen
    ]
    return JobInvite.objects.bulk_create(invites)


def expire_stale_invites() -> int:
    """Expire overdue pending invites and trigger replacement matching per request."""
    now = timezone.now()
    request_ids = list(
        JobInvite.objects.filter(
            status=JobInvite.Status.PENDING,
            expires_at__lte=now,
        )
        .order_by("request_id")
        .values_list("request_id", flat=True)
        .distinct()
    )

    total_expired = 0
    for req_id in request_ids:
        with _sqlite_write_guard(), transaction.atomic():
            job_request = JobRequest.objects.select_for_update().filter(id=req_id).first()
            if job_request is None:
                continue

            expired_count = JobInvite.objects.filter(
                request=job_request,
                status=JobInvite.Status.PENDING,
                expires_at__lte=now,
            ).update(
                status=JobInvite.Status.EXPIRED,
                responded_at=now,
            )

            if expired_count > 0:
                total_expired += expired_count
                if job_request.status == JobRequest.Status.SEARCHING:
                    fill_invites(job_request)

    return total_expired


def start_job_search(job_request_id: int, employer: User) -> JobRequest:
    with _sqlite_write_guard(), transaction.atomic():
        job_request = get_object_or_404(
            JobRequest.objects.select_for_update(),
            id=job_request_id,
            employer=employer,
        )
        if job_request.status != JobRequest.Status.DRAFT:
            raise JobWorkflowError("فقط درخواست‌های پیش‌نویس قابلیت شروع جستجو دارند.")

        job_request.status = JobRequest.Status.SEARCHING
        job_request.current_round = 1
        job_request.save(update_fields=["status", "current_round", "updated_at"])
        fill_invites(job_request)
        return job_request


def accept_invite(invite_id: int, worker: User) -> JobInvite:
    now = timezone.now()
    error_to_raise: JobWorkflowError | None = None
    updated_invite: JobInvite | None = None

    with _sqlite_write_guard(), transaction.atomic():
        invite_meta = get_object_or_404(
            JobInvite.objects.values("id", "request_id"),
            id=invite_id,
            worker=worker,
        )
        job_request = JobRequest.objects.select_for_update().get(id=invite_meta["request_id"])
        invite = JobInvite.objects.select_for_update().get(id=invite_id)

        if invite.status != JobInvite.Status.PENDING:
            error_to_raise = JobWorkflowError("این دعوت قبلاً تعیین وضعیت شده است.")
        elif now >= invite.expires_at:
            invite.status = JobInvite.Status.EXPIRED
            invite.responded_at = now
            invite.save(update_fields=["status", "responded_at"])
            if job_request.status == JobRequest.Status.SEARCHING:
                fill_invites(job_request)
            error_to_raise = InviteExpiredError("مهلت پاسخ به این دعوت به پایان رسیده است.")
        elif job_request.status != JobRequest.Status.SEARCHING:
            error_to_raise = JobWorkflowError("این درخواست کار دیگر فعال نیست.")
        else:
            changed = JobInvite.objects.filter(
                id=invite.id,
                status=JobInvite.Status.PENDING,
            ).update(status=JobInvite.Status.ACCEPTED, responded_at=now)
            if changed == 0:
                error_to_raise = JobWorkflowError("این دعوت قبلاً تعیین وضعیت شده است.")
            else:
                invite.status = JobInvite.Status.ACCEPTED
                invite.responded_at = now
                updated_invite = invite

    if error_to_raise is not None:
        raise error_to_raise

    assert updated_invite is not None
    return updated_invite


def reject_invite(invite_id: int, worker: User) -> JobInvite:
    now = timezone.now()
    error_to_raise: JobWorkflowError | None = None
    updated_invite: JobInvite | None = None

    with _sqlite_write_guard(), transaction.atomic():
        invite_meta = get_object_or_404(
            JobInvite.objects.values("id", "request_id"),
            id=invite_id,
            worker=worker,
        )
        job_request = JobRequest.objects.select_for_update().get(id=invite_meta["request_id"])
        invite = JobInvite.objects.select_for_update().get(id=invite_id)

        if invite.status != JobInvite.Status.PENDING:
            error_to_raise = JobWorkflowError("این دعوت قبلاً تعیین وضعیت شده است.")
        elif now >= invite.expires_at:
            invite.status = JobInvite.Status.EXPIRED
            invite.responded_at = now
            invite.save(update_fields=["status", "responded_at"])
            if job_request.status == JobRequest.Status.SEARCHING:
                fill_invites(job_request)
            error_to_raise = InviteExpiredError("مهلت پاسخ به این دعوت به پایان رسیده است.")
        else:
            invite.status = JobInvite.Status.REJECTED
            invite.responded_at = now
            invite.save(update_fields=["status", "responded_at"])
            if job_request.status == JobRequest.Status.SEARCHING:
                fill_invites(job_request)
            updated_invite = invite

    if error_to_raise is not None:
        raise error_to_raise

    assert updated_invite is not None
    return updated_invite


def select_workers(job_request_id: int, employer: User, worker_ids: list[int]) -> JobRequest:
    from apps.chat.services import create_rooms_for_matched_request

    unique_worker_ids = list(dict.fromkeys(worker_ids))
    if not unique_worker_ids:
        raise JobWorkflowError("حداقل یک نیروی کار باید انتخاب شود.")

    with _sqlite_write_guard(), transaction.atomic():
        job_request = get_object_or_404(
            JobRequest.objects.select_for_update(),
            id=job_request_id,
            employer=employer,
        )

        if job_request.status == JobRequest.Status.MATCHED:
            existing_selected_ids = list(
                JobInvite.objects.filter(
                    request=job_request,
                    status=JobInvite.Status.SELECTED,
                ).values_list("worker_id", flat=True)
            )
            if set(unique_worker_ids) == set(existing_selected_ids):
                create_rooms_for_matched_request(job_request, unique_worker_ids)
                return job_request
            raise JobWorkflowError("این درخواست کار قبلاً تکمیل شده است.")

        if job_request.status != JobRequest.Status.SEARCHING:
            raise JobWorkflowError("امکان انتخاب نیرو فقط در وضعیت در حال جستجو وجود دارد.")

        if len(unique_worker_ids) > job_request.workers_needed:
            raise JobWorkflowError(
                f"حداکثر می‌توانید {job_request.workers_needed} نیروی کار انتخاب کنید."
            )

        accepted_invites = list(
            JobInvite.objects.select_for_update().filter(
                request=job_request,
                status=JobInvite.Status.ACCEPTED,
            )
        )
        accepted_by_worker = {inv.worker_id: inv for inv in accepted_invites}

        missing_or_invalid = [wid for wid in unique_worker_ids if wid not in accepted_by_worker]
        if missing_or_invalid:
            raise JobWorkflowError("تنها نیروهای کار پذیرفته را می‌توان انتخاب کرد.")

        selected_set = set(unique_worker_ids)
        JobInvite.objects.filter(
            request=job_request,
            worker_id__in=selected_set,
            status=JobInvite.Status.ACCEPTED,
        ).update(status=JobInvite.Status.SELECTED)

        JobInvite.objects.filter(
            request=job_request,
            status__in=[JobInvite.Status.PENDING, JobInvite.Status.ACCEPTED],
        ).exclude(worker_id__in=selected_set).update(status=JobInvite.Status.NOT_SELECTED)

        job_request.status = JobRequest.Status.MATCHED
        job_request.save(update_fields=["status", "updated_at"])
        create_rooms_for_matched_request(job_request, unique_worker_ids)
        return job_request


def reject_all_candidates(job_request_id: int, employer: User) -> JobRequest:
    with _sqlite_write_guard(), transaction.atomic():
        job_request = get_object_or_404(
            JobRequest.objects.select_for_update(),
            id=job_request_id,
            employer=employer,
        )
        if job_request.status != JobRequest.Status.SEARCHING:
            raise JobWorkflowError("این عملیات فقط در وضعیت در حال جستجو مجاز است.")

        updated = JobInvite.objects.filter(
            request=job_request,
            status=JobInvite.Status.ACCEPTED,
        ).update(status=JobInvite.Status.NOT_SELECTED)

        if updated == 0:
            raise JobWorkflowError("هنوز نیروی پذیرفته‌شده‌ای برای رد کردن وجود ندارد.")

        job_request.current_round += 1
        job_request.save(update_fields=["current_round", "updated_at"])
        fill_invites(job_request)
        return job_request


def cancel_job_request(job_request_id: int, employer: User) -> JobRequest:
    with _sqlite_write_guard(), transaction.atomic():
        job_request = get_object_or_404(
            JobRequest.objects.select_for_update(),
            id=job_request_id,
            employer=employer,
        )
        if job_request.status not in {JobRequest.Status.DRAFT, JobRequest.Status.SEARCHING}:
            raise JobWorkflowError("این درخواست قابل لغو نیست.")

        JobInvite.objects.filter(
            request=job_request,
            status__in=[JobInvite.Status.PENDING, JobInvite.Status.ACCEPTED],
        ).update(status=JobInvite.Status.NOT_SELECTED)

        job_request.status = JobRequest.Status.CANCELLED
        job_request.save(update_fields=["status", "updated_at"])
        return job_request


def match_open_requests_for_worker(worker: User) -> int:
    """Fill open searching requests matching a worker's skills that still have < batch_size active invites."""
    worker_profile = getattr(worker, "worker_profile", None)
    if worker_profile is None or not worker_profile.work_modes:
        return 0
    skill_ids = list(worker_profile.skills.values_list("id", flat=True))
    if not skill_ids:
        return 0

    open_req_ids = list(
        JobRequest.objects.filter(
            status=JobRequest.Status.SEARCHING,
            target_worker__isnull=True,
            category_id__in=skill_ids,
        )
        .exclude(employer=worker)
        .exclude(invites__worker=worker)
        .order_by("id")
        .values_list("id", flat=True)
    )

    invited_count = 0
    for req_id in open_req_ids:
        with _sqlite_write_guard(), transaction.atomic():
            job_request = JobRequest.objects.select_for_update().filter(id=req_id).first()
            if job_request is None or job_request.status != JobRequest.Status.SEARCHING:
                continue
            created = fill_invites(job_request)
            invited_count += len(created)
    return invited_count


def apply_to_job(job_request_id: int, worker: User) -> JobInvite:
    """Allow a worker with a completed worker profile to accept/apply directly from Explore/Search."""
    worker_profile = getattr(worker, "worker_profile", None)
    if (
        worker_profile is None
        or not worker_profile.work_modes
        or not worker_profile.skills.exists()
    ):
        raise JobWorkflowError(
            "ابتدا مهارت‌ها و نحوه همکاری خود را در بخش پروفایل نیروی کار تکمیل کنید."
        )

    now = timezone.now()
    ttl_seconds = int(getattr(settings, "JOB_INVITE_TTL_SECONDS", 600))

    with _sqlite_write_guard(), transaction.atomic():
        job_request = get_object_or_404(
            JobRequest.objects.select_for_update(),
            id=job_request_id,
        )
        if job_request.employer_id == worker.id:
            raise JobWorkflowError("امکان اعلام آمادگی برای درخواست ثبت‌شده توسط خودتان وجود ندارد.")

        if (
            job_request.target_worker_id is not None
            and job_request.target_worker_id != worker.id
        ):
            raise JobWorkflowError("این سفارش کار به‌صورت اختصاصی برای کاربر دیگری ثبت شده است.")

        if job_request.status != JobRequest.Status.SEARCHING:
            raise JobWorkflowError("این درخواست کار در حال حاضر فعال نیست.")

        existing = (
            JobInvite.objects.select_for_update()
            .filter(request=job_request, worker=worker)
            .first()
        )
        if existing is not None:
            if existing.status in {JobInvite.Status.PENDING, JobInvite.Status.EXPIRED}:
                existing.status = JobInvite.Status.ACCEPTED
                existing.round = job_request.current_round
                existing.responded_at = now
                existing.save(update_fields=["status", "round", "responded_at"])
                return existing
            raise JobWorkflowError("وضعیت درخواست شما برای این کار قبلاً ثبت شده است.")

        return JobInvite.objects.create(
            request=job_request,
            worker=worker,
            round=job_request.current_round,
            status=JobInvite.Status.ACCEPTED,
            expires_at=now + timedelta(seconds=ttl_seconds),
            responded_at=now,
        )
