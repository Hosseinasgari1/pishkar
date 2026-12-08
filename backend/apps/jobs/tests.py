from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO, StringIO
import tempfile
from unittest.mock import patch

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connections
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.jobs.models import JobInvite, JobMedia, JobRequest
from apps.jobs.services.matching import JobWorkflowError, accept_invite, fill_invites
from apps.profiles.models import EmployerProfile, Profile, SkillCategory, WorkerProfile


def _make_png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (24, 24), color="navy").save(buf, format="PNG")
    return buf.getvalue()


def _make_mp4_bytes() -> bytes:
    # Minimal valid ISO BMFF ftyp box header for MP4 magic bytes detection
    return b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41" + (b"\x00" * 32)


def _create_verified_user(
    username: str,
    phone: str,
    role: str,
    *,
    skill: SkillCategory | None = None,
    full_name: str = "",
    city: str = "تهران",
    completed: bool = True,
) -> User:
    user = User.objects.create_user(
        username=username,
        phone=phone,
        password="StrongPassword!123",
        is_active=True,
        is_phone_verified=True,
        role=role,
    )
    profile, _ = Profile.objects.get_or_create(user=user)
    profile.full_name = full_name or username
    profile.city = city
    profile.is_completed = completed
    profile.save()

    if role == User.Role.WORKER:
        wp, _ = WorkerProfile.objects.get_or_create(user=user)
        wp.work_modes = ["remote", "onsite"]
        wp.save()
        if skill is not None:
            wp.skills.add(skill)
    elif role == User.Role.EMPLOYER:
        EmployerProfile.objects.get_or_create(user=user)
    return user


class JobsPhase2Tests(APITestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def setUp(self):
        cache.clear()
        self.programming = SkillCategory.objects.get(pk=19)
        self.other_skill = SkillCategory.objects.get(pk=2)

        self.employer = _create_verified_user(
            "emp_main", "09121000001", User.Role.EMPLOYER, full_name="کارفرمای اصلی"
        )
        self.other_employer = _create_verified_user(
            "emp_other", "09121000002", User.Role.EMPLOYER, full_name="کارفرمای دیگر"
        )

        self.workers = [
            _create_verified_user(
                f"wrk_{i}",
                f"0912200000{i}",
                User.Role.WORKER,
                skill=self.programming,
                full_name=f"نیروی {i}",
            )
            for i in range(1, 8)
        ]
        # Worker in another skill category (should NOT be matched to programming jobs)
        self.non_matching_worker = _create_verified_user(
            "wrk_plumber",
            "09122000099",
            User.Role.WORKER,
            skill=self.other_skill,
            full_name="لوله‌کش",
        )

    def _auth_client(self, user: User) -> APIClient:
        client = APIClient()
        res = client.post(
            reverse("auth-login"),
            {"username": user.username, "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return client

    def _create_draft_request(
        self,
        client: APIClient,
        *,
        workers_needed: int = 1,
        description: str = "ساخت وب‌سایت فروشگاهی با Django و React",
    ) -> dict:
        res = client.post(
            reverse("job-request-list-create"),
            {
                "description": description,
                "category": self.programming.id,
                "metrics": {"project_type": "وب‌سایت", "technology": "Django"},
                "workers_needed": workers_needed,
                "is_urgent": True,
                "work_mode": JobRequest.WorkMode.REMOTE,
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        return res.data

    def test_categories_endpoint_returns_programming_and_metrics(self):
        client = self._auth_client(self.employer)
        res = client.get(reverse("job-categories"))
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data), 1)
        self.assertEqual(res.data[0]["name"], "برنامه‌نویسی")
        self.assertGreaterEqual(len(res.data[0]["metrics"]), 3)

    def test_dual_role_user_explore_apply_and_self_job_guards(self):
        # Incomplete base profile is blocked from job actions
        incomplete_user = _create_verified_user(
            "incomplete_u", "09128880001", User.Role.WORKER, completed=False
        )
        inc_client = self._auth_client(incomplete_user)
        self.assertEqual(
            inc_client.get(reverse("job-explore-list")).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            inc_client.post(
                reverse("job-request-list-create"),
                {"description": "x", "category": self.programming.id, "work_mode": "remote"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Unified user with role=None and completed base profile can post a request
        dual_user = _create_verified_user(
            "dual_user", "09128880002", User.Role.EMPLOYER, completed=True
        )
        dual_user.role = None
        dual_user.save(update_fields=["role"])
        dual_client = self._auth_client(dual_user)

        own_req = self._create_draft_request(dual_client, description="پروژه خودم")
        dual_client.post(reverse("job-request-search", args=[own_req["id"]]))

        # Same user also has another employer's job available in Explore
        emp_client = self._auth_client(self.employer)
        other_req = self._create_draft_request(emp_client, description="پروژه کارفرمای دیگر")
        emp_client.post(reverse("job-request-search", args=[other_req["id"]]))

        # Without worker skills, explore works (shows worker_profile_completed=False) but apply fails
        explore_before = dual_client.get(reverse("job-explore-list"))
        self.assertEqual(explore_before.status_code, status.HTTP_200_OK)
        self.assertFalse(explore_before.data["worker_profile_completed"])
        job_ids_before = [item["id"] for item in explore_before.data["results"]]
        self.assertIn(other_req["id"], job_ids_before)
        self.assertNotIn(own_req["id"], job_ids_before)

        apply_no_skills = dual_client.post(reverse("job-apply", args=[other_req["id"]]))
        self.assertEqual(apply_no_skills.status_code, status.HTTP_400_BAD_REQUEST)

        # Complete worker profile on dual_user
        dual_client.patch(
            reverse("me-profile"),
            {"skill_ids": [self.programming.id], "work_modes": ["remote"]},
            format="json",
        )

        # Cannot apply to own job request
        self_apply = dual_client.post(reverse("job-apply", args=[own_req["id"]]))
        self.assertEqual(self_apply.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            JobInvite.objects.filter(request_id=own_req["id"], worker=dual_user).exists()
        )

        # Apply to other employer's job from Explore -> becomes ACCEPTED candidate for employer
        apply_ok = dual_client.post(reverse("job-apply", args=[other_req["id"]]))
        self.assertEqual(apply_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(apply_ok.data["status"], JobInvite.Status.ACCEPTED)

        emp_detail = emp_client.get(reverse("job-request-detail", args=[other_req["id"]]))
        self.assertTrue(
            any(c["worker_id"] == dual_user.id for c in emp_detail.data["candidates"])
        )

    def test_job_request_accepts_and_validates_optional_work_location(self):
        emp_client = self._auth_client(self.employer)

        bad_coords = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "درخواست با مختصات ناقص",
                "category": self.programming.id,
                "work_mode": JobRequest.WorkMode.WORKER_COMES,
                "lat": "35.700000",
            },
            format="json",
        )
        self.assertEqual(bad_coords.status_code, status.HTTP_400_BAD_REQUEST)

        valid_loc = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "درخواست حضوری با لوکیشن",
                "category": self.programming.id,
                "work_mode": JobRequest.WorkMode.WORKER_COMES,
                "address": "تهران، میدان ونک",
                "lat": "35.757500",
                "lng": "51.410000",
            },
            format="json",
        )
        self.assertEqual(valid_loc.status_code, status.HTTP_201_CREATED)
        self.assertEqual(valid_loc.data["address"], "تهران، میدان ونک")
        self.assertEqual(valid_loc.data["lat"], "35.757500")
        self.assertEqual(valid_loc.data["lng"], "51.410000")

    def test_other_users_cannot_access_foreign_requests_or_invites(self):
        emp_client = self._auth_client(self.employer)
        other_emp_client = self._auth_client(self.other_employer)

        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        res_foreign_req = other_emp_client.get(
            reverse("job-request-detail", args=[req_data["id"]])
        )
        self.assertEqual(res_foreign_req.status_code, status.HTTP_404_NOT_FOUND)

        res_foreign_search = other_emp_client.post(
            reverse("job-request-cancel", args=[req_data["id"]])
        )
        self.assertEqual(res_foreign_search.status_code, status.HTTP_404_NOT_FOUND)

        invite = JobInvite.objects.filter(request_id=req_data["id"]).first()
        other_worker = next(
            w for w in self.workers if not JobInvite.objects.filter(request_id=req_data["id"], worker=w).exists()
        )
        other_wrk_client = self._auth_client(other_worker)

        res_foreign_inv = other_wrk_client.get(reverse("worker-invite-detail", args=[invite.id]))
        self.assertEqual(res_foreign_inv.status_code, status.HTTP_404_NOT_FOUND)

        res_foreign_acc = other_wrk_client.post(reverse("worker-invite-accept", args=[invite.id]))
        self.assertEqual(res_foreign_acc.status_code, status.HTTP_404_NOT_FOUND)

    def test_start_search_creates_exactly_three_unique_invites_and_hides_contact_info(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)

        search_res = emp_client.post(reverse("job-request-search", args=[req_data["id"]]))
        self.assertEqual(search_res.status_code, status.HTTP_200_OK)
        self.assertEqual(search_res.data["status"], JobRequest.Status.SEARCHING)

        invites = JobInvite.objects.filter(request_id=req_data["id"])
        self.assertEqual(invites.count(), 3)
        self.assertEqual(invites.values("worker_id").distinct().count(), 3)
        self.assertFalse(invites.filter(worker=self.non_matching_worker).exists())

        # Re-running fill_invites must NOT exceed 3 or create duplicates
        job_req = JobRequest.objects.get(pk=req_data["id"])
        extra = fill_invites(job_req)
        self.assertEqual(len(extra), 0)
        self.assertEqual(JobInvite.objects.filter(request=job_req).count(), 3)

        # Editing after search starts must be rejected
        patch_after = emp_client.patch(
            reverse("job-request-detail", args=[req_data["id"]]),
            {"description": "ویرایش پس از جستجو"},
            format="json",
        )
        self.assertEqual(patch_after.status_code, status.HTTP_400_BAD_REQUEST)

        # Invited worker accepts; verify privacy in both directions
        inv = invites.first()
        wrk_client = self._auth_client(inv.worker)
        inv_detail = wrk_client.get(reverse("worker-invite-detail", args=[inv.id]))
        self.assertEqual(inv_detail.status_code, status.HTTP_200_OK)
        self.assertNotIn("employer", inv_detail.data["job"])
        self.assertNotIn("phone", str(inv_detail.data))

        acc_res = wrk_client.post(reverse("worker-invite-accept", args=[inv.id]))
        self.assertEqual(acc_res.status_code, status.HTTP_200_OK)
        self.assertEqual(acc_res.data["status"], JobInvite.Status.ACCEPTED)

        emp_detail = emp_client.get(reverse("job-request-detail", args=[req_data["id"]]))
        self.assertEqual(len(emp_detail.data["candidates"]), 1)
        cand = emp_detail.data["candidates"][0]
        self.assertIn("full_name", cand)
        self.assertIn("city", cand)
        self.assertIn("skills", cand)
        self.assertNotIn("phone", cand)
        self.assertNotIn("username", cand)

    def test_reject_or_expiry_of_invite_triggers_replacement(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        invites = list(JobInvite.objects.filter(request_id=req_data["id"]))
        self.assertEqual(len(invites), 3)

        # Worker 1 rejects -> replacement (4th invite) created immediately
        inv1 = invites[0]
        wrk1_client = self._auth_client(inv1.worker)
        rej_res = wrk1_client.post(reverse("worker-invite-reject", args=[inv1.id]))
        self.assertEqual(rej_res.status_code, status.HTTP_200_OK)
        self.assertEqual(rej_res.data["status"], JobInvite.Status.REJECTED)

        all_invites = JobInvite.objects.filter(request_id=req_data["id"])
        self.assertEqual(all_invites.count(), 4)
        self.assertEqual(all_invites.filter(status=JobInvite.Status.PENDING).count(), 3)

        # Invite 2 expires -> polling GET triggers expiry + replacement (5th invite)
        inv2 = invites[1]
        JobInvite.objects.filter(pk=inv2.id).update(
            expires_at=timezone.now() - timedelta(seconds=10)
        )
        emp_detail = emp_client.get(reverse("job-request-detail", args=[req_data["id"]]))
        self.assertEqual(emp_detail.status_code, status.HTTP_200_OK)

        inv2.refresh_from_db()
        self.assertEqual(inv2.status, JobInvite.Status.EXPIRED)
        self.assertEqual(JobInvite.objects.filter(request_id=req_data["id"]).count(), 5)
        self.assertEqual(
            JobInvite.objects.filter(
                request_id=req_data["id"], status=JobInvite.Status.PENDING
            ).count(),
            3,
        )

    def test_no_candidates_does_not_error_and_stays_searching(self):
        # Remove programming skill from all workers so 0 candidates match
        for w in self.workers:
            w.worker_profile.skills.clear()

        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        search_res = emp_client.post(reverse("job-request-search", args=[req_data["id"]]))
        self.assertEqual(search_res.status_code, status.HTTP_200_OK)
        self.assertEqual(search_res.data["status"], JobRequest.Status.SEARCHING)
        self.assertEqual(JobInvite.objects.filter(request_id=req_data["id"]).count(), 0)

    def test_reject_all_invites_next_batch_in_new_round(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        round1_invites = list(JobInvite.objects.filter(request_id=req_data["id"], round=1))
        self.assertEqual(len(round1_invites), 3)
        round1_worker_ids = {inv.worker_id for inv in round1_invites}

        for inv in round1_invites:
            c = self._auth_client(inv.worker)
            res = c.post(reverse("worker-invite-accept", args=[inv.id]))
            self.assertEqual(res.status_code, status.HTTP_200_OK)

        reject_all_res = emp_client.post(reverse("job-request-reject-all", args=[req_data["id"]]))
        self.assertEqual(reject_all_res.status_code, status.HTTP_200_OK)
        self.assertEqual(reject_all_res.data["current_round"], 2)
        self.assertEqual(reject_all_res.data["status"], JobRequest.Status.SEARCHING)

        round2_invites = list(JobInvite.objects.filter(request_id=req_data["id"], round=2))
        self.assertEqual(len(round2_invites), 3)
        round2_worker_ids = {inv.worker_id for inv in round2_invites}
        self.assertEqual(len(round1_worker_ids & round2_worker_ids), 0)

        for inv in round1_invites:
            inv.refresh_from_db()
            self.assertEqual(inv.status, JobInvite.Status.NOT_SELECTED)

    def test_select_workers_enforces_workers_needed_limit_and_matches(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client, workers_needed=2)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        invites = list(JobInvite.objects.filter(request_id=req_data["id"]))
        for inv in invites:
            c = self._auth_client(inv.worker)
            c.post(reverse("worker-invite-accept", args=[inv.id]))

        # Selecting 3 workers when workers_needed=2 must fail
        over_select = emp_client.post(
            reverse("job-request-select", args=[req_data["id"]]),
            {"worker_ids": [inv.worker_id for inv in invites]},
            format="json",
        )
        self.assertEqual(over_select.status_code, status.HTTP_400_BAD_REQUEST)

        # Selecting 2 workers succeeds -> matched
        chosen_ids = [invites[0].worker_id, invites[1].worker_id]
        ok_select = emp_client.post(
            reverse("job-request-select", args=[req_data["id"]]),
            {"worker_ids": chosen_ids},
            format="json",
        )
        self.assertEqual(ok_select.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_select.data["status"], JobRequest.Status.MATCHED)

        invites[0].refresh_from_db()
        invites[1].refresh_from_db()
        invites[2].refresh_from_db()
        self.assertEqual(invites[0].status, JobInvite.Status.SELECTED)
        self.assertEqual(invites[1].status, JobInvite.Status.SELECTED)
        self.assertEqual(invites[2].status, JobInvite.Status.NOT_SELECTED)

    def test_media_validation_magic_bytes_size_count_and_uuid_storage(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        upload_url = reverse("job-media-upload", args=[req_data["id"]])

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                # Forged extension (.jpg containing plain text) must be rejected via magic bytes
                fake_jpg = SimpleUploadedFile(
                    "evil.jpg", b"not actually a jpeg", content_type="image/jpeg"
                )
                bad_magic = emp_client.post(upload_url, {"file": fake_jpg}, format="multipart")
                self.assertEqual(bad_magic.status_code, status.HTTP_400_BAD_REQUEST)

                # Audio kind is disabled
                audio_res = emp_client.post(
                    upload_url,
                    {
                        "kind": "audio",
                        "file": SimpleUploadedFile("a.mp3", b"ID3...", content_type="audio/mpeg"),
                    },
                    format="multipart",
                )
                self.assertEqual(audio_res.status_code, status.HTTP_400_BAD_REQUEST)

                # Oversized image (> 5MB) rejected
                with patch("apps.jobs.media.MAX_IMAGE_SIZE_BYTES", 10):
                    big_img = SimpleUploadedFile(
                        "pic.png", _make_png_bytes(), content_type="image/png"
                    )
                    too_big = emp_client.post(upload_url, {"file": big_img}, format="multipart")
                    self.assertEqual(too_big.status_code, status.HTTP_400_BAD_REQUEST)

                # Upload 5 valid images -> succeeds, filename uses UUID, 6th rejected
                for i in range(5):
                    img = SimpleUploadedFile(
                        f"photo_{i}.png", _make_png_bytes(), content_type="image/png"
                    )
                    r = emp_client.post(upload_url, {"file": img}, format="multipart")
                    self.assertEqual(r.status_code, status.HTTP_201_CREATED)
                    self.assertEqual(r.data["kind"], "image")
                    self.assertNotIn(f"photo_{i}", r.data["url"])

                sixth = emp_client.post(
                    upload_url,
                    {"file": SimpleUploadedFile("extra.png", _make_png_bytes(), content_type="image/png")},
                    format="multipart",
                )
                self.assertEqual(sixth.status_code, status.HTTP_400_BAD_REQUEST)

                # Upload 1 valid MP4 -> succeeds, 2nd rejected
                vid1 = SimpleUploadedFile("clip.mp4", _make_mp4_bytes(), content_type="video/mp4")
                v_res = emp_client.post(upload_url, {"file": vid1}, format="multipart")
                self.assertEqual(v_res.status_code, status.HTTP_201_CREATED)
                self.assertEqual(v_res.data["kind"], "video")

                vid2 = SimpleUploadedFile("clip2.mp4", _make_mp4_bytes(), content_type="video/mp4")
                v_over = emp_client.post(upload_url, {"file": vid2}, format="multipart")
                self.assertEqual(v_over.status_code, status.HTTP_400_BAD_REQUEST)

                # Delete one media item
                mid = v_res.data["id"]
                del_res = emp_client.delete(
                    reverse("job-media-delete", args=[req_data["id"], mid])
                )
                self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)
                self.assertFalse(JobMedia.objects.filter(pk=mid).exists())

    def test_expire_invites_management_command(self):
        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        first_invite = JobInvite.objects.filter(request_id=req_data["id"]).first()
        JobInvite.objects.filter(pk=first_invite.id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )

        out = StringIO()
        call_command("expire_invites", stdout=out)
        self.assertIn("Expired 1", out.getvalue())
        first_invite.refresh_from_db()
        self.assertEqual(first_invite.status, JobInvite.Status.EXPIRED)
        self.assertEqual(JobInvite.objects.filter(request_id=req_data["id"]).count(), 4)

    def test_matching_breaks_ties_by_least_recent_invite(self):
        # First job invites 3 workers; second job must prefer the remaining workers with 0 recent invites
        req1 = JobRequest.objects.create(
            employer=self.employer,
            description="درخواست اول",
            category=self.programming,
            work_mode=JobRequest.WorkMode.REMOTE,
            status=JobRequest.Status.SEARCHING,
        )
        invites1 = fill_invites(req1)
        invited_first_ids = {inv.worker_id for inv in invites1}
        self.assertEqual(len(invited_first_ids), 3)

        req2 = JobRequest.objects.create(
            employer=self.employer,
            description="درخواست دوم",
            category=self.programming,
            work_mode=JobRequest.WorkMode.REMOTE,
            status=JobRequest.Status.SEARCHING,
        )
        invites2 = fill_invites(req2)
        invited_second_ids = {inv.worker_id for inv in invites2}
        self.assertEqual(len(invited_second_ids), 3)
        self.assertEqual(len(invited_first_ids & invited_second_ids), 0)

    def test_active_logged_in_worker_beats_dormant_worker_on_tie(self):
        # All workers start with last_login=None; log in with the last worker
        active_worker = self.workers[-1]
        self._auth_client(active_worker)

        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))

        self.assertTrue(
            JobInvite.objects.filter(
                request_id=req_data["id"],
                worker=active_worker,
            ).exists()
        )

    def test_late_joining_worker_is_matched_to_open_searching_request(self):
        for w in self.workers:
            w.worker_profile.skills.clear()

        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        emp_client.post(reverse("job-request-search", args=[req_data["id"]]))
        self.assertEqual(JobInvite.objects.filter(request_id=req_data["id"]).count(), 0)

        # New worker finishes onboarding profile with programming skill
        new_worker = _create_verified_user(
            "late_worker",
            "09124000099",
            User.Role.WORKER,
            completed=False,
        )
        wrk_client = self._auth_client(new_worker)
        prof_res = wrk_client.patch(
            reverse("me-profile"),
            {
                "full_name": "کاربر جدید",
                "national_code": "1234567891",
                "city": "تهران",
                "skill_ids": [self.programming.id],
                "work_modes": ["remote"],
            },
            format="json",
        )
        self.assertEqual(prof_res.status_code, status.HTTP_200_OK)
        self.assertTrue(
            JobInvite.objects.filter(
                request_id=req_data["id"],
                worker=new_worker,
                status=JobInvite.Status.PENDING,
            ).exists()
        )

    def test_multi_select_job_work_modes_remote_guard_and_location_clearing(self):
        from apps.jobs.models import JobCategoryConfig
        from apps.profiles.models import WorkerSkillSetting

        gardening = SkillCategory.objects.get(pk=13)
        JobCategoryConfig.objects.get_or_create(category=gardening, defaults={"is_active": True})

        emp_client = self._auth_client(self.employer)
        cats_res = emp_client.get(reverse("job-categories"))
        self.assertEqual(cats_res.status_code, status.HTTP_200_OK)
        prog_cat = next(c for c in cats_res.data if c["id"] == self.programming.id)
        gard_cat = next(c for c in cats_res.data if c["id"] == gardening.id)
        self.assertTrue(prog_cat["supports_remote"])
        self.assertFalse(gard_cat["supports_remote"])

        # Non-remote skill (gardening) must reject remote work_modes
        bad_remote = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "باغبانی حیاط",
                "category": gardening.id,
                "work_modes": ["remote"],
            },
            format="json",
        )
        self.assertEqual(bad_remote.status_code, status.HTTP_400_BAD_REQUEST)

        # Without worker_comes, lat/lng/address are stripped
        no_loc_res = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "مراجعه کارفرما به دفتر",
                "category": gardening.id,
                "work_modes": ["employer_goes"],
                "lat": 35.7,
                "lng": 51.4,
                "address": "تهران",
            },
            format="json",
        )
        self.assertEqual(no_loc_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(no_loc_res.data["work_modes"], ["employer_goes"])
        self.assertIsNone(no_loc_res.data["lat"])
        self.assertIsNone(no_loc_res.data["lng"])
        self.assertIsNone(no_loc_res.data["address"])

        # Exceeding free-plan max workers_needed (10) must fail
        over_limit = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "درخواست بیش از حد مجاز",
                "category": gardening.id,
                "work_modes": ["worker_comes"],
                "workers_needed": 11,
            },
            format="json",
        )
        self.assertEqual(over_limit.status_code, status.HTTP_400_BAD_REQUEST)

        # Multi-select on remote-capable skill (programming): remote + worker_comes keeps location
        WorkerSkillSetting.objects.update_or_create(
            worker_profile=self.workers[0].worker_profile,
            skill=self.programming,
            defaults={"work_modes": ["employer_location"]},
        )
        # Worker restricted to worker_location only should NOT match ["remote", "worker_comes"]
        for other_wrk in self.workers[1:]:
            WorkerSkillSetting.objects.update_or_create(
                worker_profile=other_wrk.worker_profile,
                skill=self.programming,
                defaults={"work_modes": ["worker_location"]},
            )
        multi_res = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "طراحی سایت با امکان حضور یا دورکاری",
                "category": self.programming.id,
                "work_modes": ["remote", "worker_comes"],
                "lat": 35.72,
                "lng": 51.41,
                "address": "ولیعصر",
            },
            format="json",
        )
        self.assertEqual(multi_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(multi_res.data["work_modes"], ["remote", "worker_comes"])
        self.assertIsNotNone(multi_res.data["lat"])

        start_res = emp_client.post(
            reverse("job-request-search", args=[multi_res.data["id"]])
        )
        self.assertEqual(start_res.status_code, status.HTTP_200_OK)
        self.assertTrue(
            JobInvite.objects.filter(
                request_id=multi_res.data["id"],
                worker=self.workers[0],
            ).exists()
        )
        self.assertEqual(
            JobInvite.objects.filter(request_id=multi_res.data["id"]).count(),
            1,
        )

    def test_direct_targeted_worker_order_invites_only_target_and_blocks_explore(self):
        target_worker = self.workers[3]
        bystander_worker = self.workers[0]
        emp_client = self._auth_client(self.employer)
        bystander_client = self._auth_client(bystander_worker)

        # Self-targeting must be rejected
        self_res = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "سفارش به خودم",
                "category": self.programming.id,
                "target_worker": self.employer.id,
                "work_modes": ["remote"],
            },
            format="json",
        )
        self.assertEqual(self_res.status_code, status.HTTP_400_BAD_REQUEST)

        create_res = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "سفارش مستقیم به متخصص انتخابی",
                "category": self.programming.id,
                "target_worker": target_worker.id,
                "workers_needed": 4,
                "work_modes": ["remote"],
            },
            format="json",
        )
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(create_res.data["workers_needed"], 1)
        self.assertEqual(create_res.data["target_worker"]["id"], target_worker.id)

        req_id = create_res.data["id"]
        search_res = emp_client.post(reverse("job-request-search", args=[req_id]))
        self.assertEqual(search_res.status_code, status.HTTP_200_OK)

        invites = list(JobInvite.objects.filter(request_id=req_id))
        self.assertEqual(len(invites), 1)
        self.assertEqual(invites[0].worker_id, target_worker.id)

        # Other workers must NOT see direct orders in Explore and cannot apply
        explore_res = bystander_client.get(reverse("job-explore-list"))
        self.assertEqual(explore_res.status_code, status.HTTP_200_OK)
        self.assertNotIn(req_id, [item["id"] for item in explore_res.data["results"]])

        apply_res = bystander_client.post(reverse("job-apply", args=[req_id]))
        self.assertEqual(apply_res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_verified_skill_credential_ranks_worker_higher_in_matching(self):
        from apps.profiles.models import WorkerCredential

        # Make workers[-1] (normally last by id tie-breaker) hold a verified credential in programming,
        # while workers[0] has only a PENDING endorsement (must NOT boost priority yet).
        WorkerCredential.objects.create(
            user=self.workers[-1],
            skill=self.programming,
            kind=WorkerCredential.Kind.CERTIFICATE,
            credential_type=WorkerCredential.CredentialType.UNIVERSITY_DEGREE,
            tracking_code="UNI-554433",
            title="مدرک دانشگاهی",
            verification_status=WorkerCredential.VerificationStatus.VERIFIED,
        )
        WorkerCredential.objects.create(
            user=self.workers[0],
            skill=self.programming,
            kind=WorkerCredential.Kind.CERTIFICATE,
            credential_type=WorkerCredential.CredentialType.PEER_ENDORSEMENT,
            title="تایید در انتظار",
            verification_status=WorkerCredential.VerificationStatus.PENDING,
        )

        emp_client = self._auth_client(self.employer)
        req_data = self._create_draft_request(emp_client)
        with self.settings(JOB_INVITE_BATCH_SIZE=1):
            start_res = emp_client.post(reverse("job-request-search", args=[req_data["id"]]))
            self.assertEqual(start_res.status_code, status.HTTP_200_OK)

        invites = list(JobInvite.objects.filter(request_id=req_data["id"]))
        self.assertEqual(len(invites), 1)
        self.assertEqual(invites[0].worker_id, self.workers[-1].id)


class ConcurrentInviteAcceptTests(TransactionTestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def test_two_concurrent_accepts_on_same_invite_do_not_race(self):
        programming = SkillCategory.objects.get(pk=19)
        employer = _create_verified_user("race_emp", "09123000001", User.Role.EMPLOYER)
        worker = _create_verified_user(
            "race_wrk", "09123000002", User.Role.WORKER, skill=programming
        )

        job_req = JobRequest.objects.create(
            employer=employer,
            description="تست همزمانی",
            category=programming,
            work_mode=JobRequest.WorkMode.REMOTE,
            status=JobRequest.Status.SEARCHING,
        )
        fill_invites(job_req)
        invite = JobInvite.objects.get(request=job_req, worker=worker)

        def attempt_accept():
            connections.close_all()
            try:
                accept_invite(invite.id, worker)
                return "accepted"
            except JobWorkflowError:
                return "rejected_duplicate"

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(attempt_accept)
            f2 = pool.submit(attempt_accept)
            results = [f1.result(), f2.result()]

        self.assertEqual(sorted(results), ["accepted", "rejected_duplicate"])
        invite.refresh_from_db()
        self.assertEqual(invite.status, JobInvite.Status.ACCEPTED)

    def test_two_different_workers_accept_concurrently_without_race(self):
        programming = SkillCategory.objects.get(pk=19)
        employer = _create_verified_user("race_emp2", "09123000011", User.Role.EMPLOYER)
        w1 = _create_verified_user("race_w1", "09123000012", User.Role.WORKER, skill=programming)
        w2 = _create_verified_user("race_w2", "09123000013", User.Role.WORKER, skill=programming)

        job_req = JobRequest.objects.create(
            employer=employer,
            description="تست همزمانی دو نیرو",
            category=programming,
            work_mode=JobRequest.WorkMode.REMOTE,
            status=JobRequest.Status.SEARCHING,
        )
        fill_invites(job_req)
        inv1 = JobInvite.objects.get(request=job_req, worker=w1)
        inv2 = JobInvite.objects.get(request=job_req, worker=w2)

        def accept_for(inv_id: int, usr: User):
            connections.close_all()
            return accept_invite(inv_id, usr).status

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(accept_for, inv1.id, w1)
            f2 = pool.submit(accept_for, inv2.id, w2)
            statuses = [f1.result(), f2.result()]

        self.assertEqual(statuses, [JobInvite.Status.ACCEPTED, JobInvite.Status.ACCEPTED])
