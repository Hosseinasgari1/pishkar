from io import BytesIO
import tempfile

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.jobs.models import JobRequest
from apps.profiles.models import (
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    UserFollow,
    WorkerCredential,
    WorkerProfile,
)


class MeAndProfileTests(APITestCase):
    fixtures = ["skill_categories.json"]

    def setUp(self):
        cache.clear()
        self.me_url = reverse("me-detail")
        self.role_url = reverse("me-role")
        self.profile_url = reverse("me-profile")
        self.skills_url = reverse("skill-categories")
        self.login_url = reverse("auth-login")

        self.user = User.objects.create_user(
            username="worker1",
            phone="09121234567",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )

    def _authenticate(self, user: User | None = None):
        target = user or self.user
        res = self.client.post(
            self.login_url,
            {"username": target.username, "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")

    def test_me_endpoints_require_authentication(self):
        self.assertEqual(self.client.get(self.me_url).status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.patch(self.me_url, {}).status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(
            self.client.post(self.role_url, {"role": "worker"}).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertEqual(
            self.client.get(self.profile_url).status_code, status.HTTP_401_UNAUTHORIZED
        )
        self.assertEqual(
            self.client.patch(self.profile_url, {}).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_role_can_be_selected_once_and_not_changed_afterward(self):
        self._authenticate()

        first_res = self.client.post(self.role_url, {"role": "worker"}, format="json")
        self.assertEqual(first_res.status_code, status.HTTP_200_OK)
        self.assertEqual(first_res.data["user"]["role"], "worker")
        self.assertTrue(WorkerProfile.objects.filter(user=self.user).exists())

        # Second attempt via /api/me/role/ must be rejected
        second_res = self.client.post(self.role_url, {"role": "employer"}, format="json")
        self.assertEqual(second_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Attempt via PATCH /api/me/ must also be rejected
        patch_me_res = self.client.patch(self.me_url, {"role": "employer"}, format="json")
        self.assertEqual(patch_me_res.status_code, status.HTTP_400_BAD_REQUEST)

        self.user.refresh_from_db()
        self.assertEqual(self.user.role, "worker")

    def test_worker_profile_completion_with_skills_modes_location_and_avatar(self):
        self._authenticate()

        # Onboarding without national_code must be rejected
        missing_nc = self.client.patch(
            self.profile_url,
            {"full_name": "رضا محمدی", "city": "تهران"},
            format="json",
        )
        self.assertEqual(missing_nc.status_code, status.HTTP_400_BAD_REQUEST)

        # Invalid check digit or repeated digits must be rejected
        bad_nc = self.client.patch(
            self.profile_url,
            {"full_name": "رضا محمدی", "national_code": "1111111111"},
            format="json",
        )
        self.assertEqual(bad_nc.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid Persian digits national_code + full_name completes onboarding
        base_res = self.client.patch(
            self.profile_url,
            {
                "full_name": "رضا محمدی",
                "national_code": "۰۰۸۴۵۷۵۹۴۸",
                "city": "تهران",
                "company_name": "توسعه‌گر",
            },
            format="json",
        )
        self.assertEqual(base_res.status_code, status.HTTP_200_OK)
        self.assertTrue(base_res.data["is_completed"])
        self.assertEqual(base_res.data["national_code"], "0084575948")
        self.assertFalse(base_res.data["worker_completed"])
        self.assertEqual(base_res.data["employer_profile"]["company_name"], "توسعه‌گر")

        # Updating worker skills without work_modes fails
        incomplete_worker = self.client.patch(
            self.profile_url,
            {"skill_ids": [SkillCategory.objects.filter(parent__isnull=False).first().id]},
            format="json",
        )
        self.assertEqual(incomplete_worker.status_code, status.HTTP_400_BAD_REQUEST)

        skills = list(SkillCategory.objects.filter(parent__isnull=False)[:2])
        self.assertGreaterEqual(len(skills), 2)

        img_io = BytesIO()
        Image.new("RGB", (32, 32), color="blue").save(img_io, format="PNG")
        avatar_file = SimpleUploadedFile(
            "avatar.png", img_io.getvalue(), content_type="image/png"
        )

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                complete = self.client.patch(
                    self.profile_url,
                    {
                        "full_name": "رضا محمدی",
                        "city": "تهران",
                        "bio": "برق‌کار با سابقه",
                        "skill_ids": f"[{skills[0].id}, {skills[1].id}]",
                        "work_modes": '["onsite", "remote"]',
                        "location": '{"lat": 35.6892, "lng": 51.3890}',
                        "avatar": avatar_file,
                    },
                    format="multipart",
                )
        self.assertEqual(complete.status_code, status.HTTP_200_OK)
        self.assertTrue(complete.data["is_completed"])
        self.assertTrue(complete.data["worker_completed"])
        self.assertEqual(complete.data["national_code"], "0084575948")
        self.assertEqual(complete.data["full_name"], "رضا محمدی")
        self.assertEqual(len(complete.data["worker_profile"]["skill_ids"]), 2)
        self.assertEqual(
            complete.data["worker_profile"]["work_modes"], ["onsite", "remote"]
        )
        self.assertAlmostEqual(complete.data["worker_profile"]["location"]["lat"], 35.6892)
        self.assertIsNotNone(complete.data["avatar"])

        me_res = self.client.get(self.me_url)
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)
        self.assertTrue(me_res.data["profile_completed"])
        self.assertTrue(me_res.data["worker_profile_completed"])

    def test_employer_profile_completion_with_optional_company(self):
        employer = User.objects.create_user(
            username="employer1",
            phone="09127654321",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )
        self._authenticate(employer)

        res = self.client.patch(
            self.profile_url,
            {
                "full_name": "سارا احمدی",
                "national_code": "0012345679",
                "city": "اصفهان",
                "bio": "مدیر پروژه ساختمانی",
                "company_name": "سازه گستر",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["is_completed"])
        self.assertEqual(res.data["national_code"], "0012345679")
        self.assertEqual(res.data["employer_profile"]["company_name"], "سازه گستر")

        # Duplicate national_code for another user is temporarily allowed
        self._authenticate(self.user)
        dup_res = self.client.patch(
            self.profile_url,
            {"full_name": "کاربر دوم", "national_code": "0012345679"},
            format="json",
        )
        self.assertEqual(dup_res.status_code, status.HTTP_200_OK)
        self.assertEqual(dup_res.data["national_code"], "0012345679")

    def test_skills_endpoint_returns_tree_from_fixture(self):
        res = self.client.get(self.skills_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(res.data), 4)
        self.assertTrue(any(len(cat["children"]) > 0 for cat in res.data))

    def test_profile_cover_headline_and_portfolio_crud(self):
        self._authenticate(self.user)

        def _make_png(name: str, color: str = "blue") -> SimpleUploadedFile:
            img_io = BytesIO()
            Image.new("RGB", (32, 32), color=color).save(img_io, format="PNG")
            return SimpleUploadedFile(name, img_io.getvalue(), content_type="image/png")

        portfolio_url = reverse("me-portfolio")

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                patch_res = self.client.patch(
                    self.profile_url,
                    {
                        "full_name": "رضا محمدی",
                        "national_code": "0084575948",
                        "headline": "برق‌کار حرفه‌ای ساختمان",
                        "bio": "اجرای صفر تا صد برق‌کشی هوشمند",
                        "city": "تهران",
                        "cover_image": _make_png("cover.png", "navy"),
                    },
                    format="multipart",
                )
                self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
                self.assertEqual(patch_res.data["headline"], "برق‌کار حرفه‌ای ساختمان")
                self.assertIsNotNone(patch_res.data["cover_image"])

                work_res = self.client.post(
                    portfolio_url,
                    {
                        "kind": "portfolio",
                        "title": "نصب تابلو برق صنعتی",
                        "image": _make_png("work1.png", "green"),
                    },
                    format="multipart",
                )
                self.assertEqual(work_res.status_code, status.HTTP_201_CREATED)
                self.assertEqual(work_res.data["kind"], "portfolio")
                self.assertEqual(work_res.data["title"], "نصب تابلو برق صنعتی")
                work_id = work_res.data["id"]

                product_res = self.client.post(
                    portfolio_url,
                    {
                        "kind": "product",
                        "title": "کلید هوشمند وای‌فای",
                        "price": 1850000,
                        "image": _make_png("product1.png", "orange"),
                    },
                    format="multipart",
                )
                self.assertEqual(product_res.status_code, status.HTTP_201_CREATED)
                self.assertEqual(product_res.data["kind"], "product")
                self.assertEqual(product_res.data["price"], 1850000)

                profile_res = self.client.get(self.profile_url)
                self.assertEqual(profile_res.status_code, status.HTTP_200_OK)
                self.assertEqual(len(profile_res.data["portfolio_items"]), 2)

                other_user = User.objects.create_user(
                    username="other_worker",
                    phone="09129998877",
                    password="StrongPassword!123",
                    is_active=True,
                    is_phone_verified=True,
                )
                self._authenticate(other_user)
                forbidden_del = self.client.delete(
                    reverse("me-portfolio-delete", args=[work_id])
                )
                self.assertEqual(forbidden_del.status_code, status.HTTP_404_NOT_FOUND)

                self._authenticate(self.user)
                own_del = self.client.delete(
                    reverse("me-portfolio-delete", args=[work_id])
                )
                self.assertEqual(own_del.status_code, status.HTTP_204_NO_CONTENT)

                after_res = self.client.get(self.profile_url)
                self.assertEqual(after_res.status_code, status.HTTP_200_OK)
                self.assertEqual(len(after_res.data["portfolio_items"]), 1)
                self.assertEqual(after_res.data["portfolio_items"][0]["kind"], "product")

                # Discontinued blog/article kind must be rejected
                discontinued_blog = self.client.post(
                    portfolio_url,
                    {
                        "kind": "blog",
                        "title": "نکات ایمنی برق",
                        "description": "محتوای وبلاگی حذف شده است.",
                    },
                    format="json",
                )
                self.assertEqual(discontinued_blog.status_code, status.HTTP_400_BAD_REQUEST)

    def test_credentials_crud_and_public_worker_profile_privacy(self):
        self._authenticate(self.user)
        skill = SkillCategory.objects.filter(parent__isnull=False).first()
        self.assertIsNotNone(skill)

        img_io = BytesIO()
        Image.new("RGB", (32, 32), color="purple").save(img_io, format="PNG")
        cert_img = SimpleUploadedFile("cert.png", img_io.getvalue(), content_type="image/png")

        credentials_url = reverse("me-credentials")
        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                setup_res = self.client.patch(
                    self.profile_url,
                    {
                        "full_name": "رضا محمدی",
                        "national_code": "0084575948",
                        "city": "تهران",
                        "headline": "تکنسین برق صنعتی",
                        "bio": "۱۰ سال سابقه نصب تابلو برق",
                        "skill_ids": [skill.id],
                        "work_modes": ["onsite", "remote"],
                        "location": {"lat": 35.6892, "lng": 51.389},
                    },
                    format="json",
                )
                self.assertEqual(setup_res.status_code, status.HTTP_200_OK)

                exp_res = self.client.post(
                    credentials_url,
                    {
                        "kind": "experience",
                        "title": "سرپرست تیم برق",
                        "organization": "شرکت نیرو سازه",
                        "period": "۱۳۹۹ تا ۱۴۰۳",
                        "description": "اجرای پروژه‌های صنعتی",
                    },
                    format="json",
                )
                self.assertEqual(exp_res.status_code, status.HTTP_201_CREATED)
                exp_id = exp_res.data["id"]

                cert_res = self.client.post(
                    credentials_url,
                    {
                        "skill_id": skill.id,
                        "kind": "certificate",
                        "title": "مدرک فنی‌حرفه‌ای برق",
                        "organization": "سازمان فنی و حرفه‌ای",
                        "period": "۱۴۰۱",
                        "document_image": cert_img,
                    },
                    format="multipart",
                )
                self.assertEqual(cert_res.status_code, status.HTTP_201_CREATED)
                self.assertIsNotNone(cert_res.data["document_image"])
                self.assertEqual(cert_res.data["skill_id"], skill.id)
                self.assertEqual(cert_res.data["skill_name"], skill.name)

                viewer = User.objects.create_user(
                    username="employer_viewer",
                    phone="09128887766",
                    password="StrongPassword!123",
                    is_active=True,
                    is_phone_verified=True,
                )
                self._authenticate(viewer)

                # Another user cannot delete worker's credential
                forb_del = self.client.delete(
                    reverse("me-credential-delete", args=[exp_id])
                )
                self.assertEqual(forb_del.status_code, status.HTTP_404_NOT_FOUND)

                public_res = self.client.get(
                    reverse("worker-public-profile", args=[self.user.id])
                )
                self.assertEqual(public_res.status_code, status.HTTP_200_OK)
                self.assertEqual(public_res.data["full_name"], "رضا محمدی")
                self.assertEqual(public_res.data["headline"], "تکنسین برق صنعتی")
                self.assertEqual(public_res.data["worker_profile"]["skills"][0]["parent_name"], skill.parent.name)
                self.assertTrue(public_res.data["worker_profile"]["has_location"])
                self.assertEqual(len(public_res.data["credentials"]), 2)
                self.assertEqual(public_res.data["stats"]["credentials_count"], 2)

                # Sensitive fields must never leak in public worker showcase
                self.assertNotIn("phone", public_res.data)
                self.assertNotIn("username", public_res.data)
                self.assertNotIn("national_code", public_res.data)
                self.assertNotIn("location", public_res.data["worker_profile"])

                self._authenticate(self.user)
                own_del = self.client.delete(
                    reverse("me-credential-delete", args=[exp_id])
                )
                self.assertEqual(own_del.status_code, status.HTTP_204_NO_CONTENT)

    def test_follow_home_feed_and_unified_explore_endpoints(self):
        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                skill = SkillCategory.objects.filter(parent__isnull=False).first()
                other_skill = (
                    SkillCategory.objects.filter(parent__isnull=False)
                    .exclude(id=skill.id)
                    .first()
                )

                # Current viewer (employer + worker with skill interest)
                viewer = User.objects.create_user(
                    username="feed_viewer",
                    phone="09120001111",
                    password="StrongPassword!123",
                    is_active=True,
                    is_phone_verified=True,
                )
                Profile.objects.update_or_create(
                    user=viewer,
                    defaults={
                        "full_name": "بیننده تست",
                        "role": "dual",
                        "headline": "برقکار",
                        "is_completed": True,
                    },
                )
                viewer_wp, _ = WorkerProfile.objects.get_or_create(user=viewer)
                viewer_wp.skills.add(skill)

                # Creator 1 (followed) with portfolio & product matching skill
                creator = User.objects.create_user(
                    username="creator_one",
                    phone="09120002222",
                    password="StrongPassword!123",
                    is_active=True,
                    is_phone_verified=True,
                )
                Profile.objects.update_or_create(
                    user=creator,
                    defaults={
                        "full_name": "استاد کریمی",
                        "role": "worker",
                        "headline": "متخصص تابلو برق",
                        "bio": "سابقه ۱۰ ساله",
                        "is_completed": True,
                    },
                )
                creator_wp, _ = WorkerProfile.objects.get_or_create(user=creator)
                creator_wp.skills.add(skill)

                def _make_png(name: str, color: str) -> SimpleUploadedFile:
                    buf = BytesIO()
                    Image.new("RGB", (120, 120), color=color).save(buf, format="PNG")
                    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")

                img1 = _make_png("port1.png", "blue")
                img2 = _make_png("prod1.png", "orange")
                portfolio_item = PortfolioItem.objects.create(
                    user=creator,
                    kind=PortfolioItem.Kind.PORTFOLIO,
                    title="نصب تابلو برق صنعتی",
                    image=img1,
                )
                product_item = PortfolioItem.objects.create(
                    user=creator,
                    kind=PortfolioItem.Kind.PRODUCT,
                    title="جعبه فیوز مینیاتوری",
                    price=1500000,
                    image=img2,
                )

                # Creator 2 (unfollowed) + open job request matching viewer skill
                employer2 = User.objects.create_user(
                    username="emp_two",
                    phone="09120003333",
                    password="StrongPassword!123",
                    is_active=True,
                    is_phone_verified=True,
                )
                Profile.objects.update_or_create(
                    user=employer2,
                    defaults={"full_name": "سارا تهرانی", "role": "employer", "is_completed": True},
                )
                job_rel = JobRequest.objects.create(
                    employer=employer2,
                    category=skill,
                    description="نیاز به تعمیر فوری کلید مینیاتوری",
                    address="تهران، سعادت‌آباد",
                    lat=35.78,
                    lng=51.37,
                    work_mode=JobRequest.WorkMode.WORKER_COMES,
                    workers_needed=1,
                    status=JobRequest.Status.SEARCHING,
                )
                JobRequest.objects.create(
                    employer=employer2,
                    category=other_skill,
                    description="نیاز به نظافت راه‌پله",
                    address="تهران، ونک",
                    lat=35.75,
                    lng=51.41,
                    work_mode=JobRequest.WorkMode.WORKER_COMES,
                    workers_needed=1,
                    status=JobRequest.Status.SEARCHING,
                )

                self._authenticate(viewer)

                # Self-follow rejected
                self_follow = self.client.post(
                    reverse("worker-follow", args=[viewer.id])
                )
                self.assertEqual(self_follow.status_code, status.HTTP_400_BAD_REQUEST)

                # Follow creator
                follow_res = self.client.post(
                    reverse("worker-follow", args=[creator.id])
                )
                self.assertEqual(follow_res.status_code, status.HTTP_200_OK)
                self.assertTrue(follow_res.data["is_following"])
                self.assertEqual(follow_res.data["followers_count"], 1)
                self.assertTrue(
                    UserFollow.objects.filter(follower=viewer, following=creator).exists()
                )

                # Public profile reflects is_following + followers_count
                pub_res = self.client.get(
                    reverse("worker-public-profile", args=[creator.id])
                )
                self.assertEqual(pub_res.status_code, status.HTTP_200_OK)
                self.assertTrue(pub_res.data["is_following"])
                self.assertEqual(pub_res.data["followers_count"], 1)

                # Home Feed returns stories, followed posts, related products, related jobs
                feed_res = self.client.get(reverse("home-feed"))
                self.assertEqual(feed_res.status_code, status.HTTP_200_OK)
                self.assertEqual(len(feed_res.data["stories"]), 1)
                self.assertEqual(feed_res.data["stories"][0]["id"], creator.id)
                self.assertEqual(len(feed_res.data["posts"]), 1)
                self.assertEqual(feed_res.data["posts"][0]["id"], portfolio_item.id)
                self.assertEqual(len(feed_res.data["related_products"]), 1)
                self.assertEqual(feed_res.data["related_products"][0]["id"], product_item.id)
                self.assertGreaterEqual(len(feed_res.data["related_jobs"]), 1)
                # Matching skill job should rank first
                self.assertEqual(feed_res.data["related_jobs"][0]["id"], job_rel.id)

                # Privacy: no phone / username / national_code anywhere
                story_creator = feed_res.data["stories"][0]
                post_creator = feed_res.data["posts"][0]["author"]
                for obj in (story_creator, post_creator):
                    self.assertNotIn("phone", obj)
                    self.assertNotIn("username", obj)
                    self.assertNotIn("national_code", obj)

                # Explore search + tab filtering
                exp_all = self.client.get(reverse("unified-explore"))
                self.assertEqual(exp_all.status_code, status.HTTP_200_OK)
                self.assertEqual(len(exp_all.data["portfolio_items"]), 1)
                self.assertEqual(len(exp_all.data["products"]), 1)
                self.assertEqual(len(exp_all.data["jobs"]), 2)
                self.assertGreaterEqual(len(exp_all.data["creators"]), 1)

                exp_q = self.client.get(
                    reverse("unified-explore"), {"q": "مینیاتوری", "tab": "all"}
                )
                self.assertEqual(exp_q.status_code, status.HTTP_200_OK)
                self.assertEqual(len(exp_q.data["portfolio_items"]), 0)
                self.assertEqual(len(exp_q.data["products"]), 1)
                self.assertEqual(len(exp_q.data["jobs"]), 1)

                # Unfollow creator
                unfollow_res = self.client.delete(
                    reverse("worker-follow", args=[creator.id])
                )
                self.assertEqual(unfollow_res.status_code, status.HTTP_200_OK)
                self.assertFalse(unfollow_res.data["is_following"])
                self.assertEqual(unfollow_res.data["followers_count"], 0)

    def test_per_skill_work_modes_capabilities_and_crud(self):
        self._authenticate(self.user)
        worker_skills_url = reverse("me-worker-skills")

        gardening = SkillCategory.objects.get(name="باغبانی و فضای سبز")
        web_dev = SkillCategory.objects.get(name="طراحی و توسعه وب")

        self.assertFalse(gardening.supports_remote)
        self.assertFalse(gardening.supports_worker_location)
        self.assertTrue(web_dev.supports_remote)
        self.assertTrue(web_dev.supports_worker_location)

        # Gardening must reject remote & worker_location
        bad_remote = self.client.post(
            worker_skills_url,
            {"skill_id": gardening.id, "work_modes": ["remote"]},
            format="json",
        )
        self.assertEqual(bad_remote.status_code, status.HTTP_400_BAD_REQUEST)

        bad_wloc = self.client.post(
            worker_skills_url,
            {"skill_id": gardening.id, "work_modes": ["worker_location"]},
            format="json",
        )
        self.assertEqual(bad_wloc.status_code, status.HTTP_400_BAD_REQUEST)

        # Register skill 1: gardening -> employer_location only (any location ignored)
        res1 = self.client.post(
            worker_skills_url,
            {
                "skill_id": gardening.id,
                "work_modes": ["employer_location"],
                "location": {"lat": 35.7, "lng": 51.4},
            },
            format="json",
        )
        self.assertEqual(res1.status_code, status.HTTP_200_OK)
        self.assertEqual(res1.data["worker_profile"]["skill_ids"], [gardening.id])
        self.assertEqual(res1.data["worker_profile"]["work_modes"], ["onsite"])
        self.assertIsNone(res1.data["worker_profile"]["location"])
        self.assertEqual(len(res1.data["worker_profile"]["skill_settings"]), 1)
        self.assertIsNone(res1.data["worker_profile"]["skill_settings"][0]["location"])

        # Register skill 2: web_dev -> remote + worker_location with coordinates
        res2 = self.client.post(
            worker_skills_url,
            {
                "skill_id": web_dev.id,
                "work_modes": ["remote", "worker_location"],
                "location": {"lat": 35.75, "lng": 51.42},
            },
            format="json",
        )
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        self.assertEqual(set(res2.data["worker_profile"]["skill_ids"]), {gardening.id, web_dev.id})
        self.assertEqual(set(res2.data["worker_profile"]["work_modes"]), {"onsite", "remote"})
        self.assertIsNotNone(res2.data["worker_profile"]["location"])
        self.assertEqual(len(res2.data["worker_profile"]["skill_settings"]), 2)

        # Delete web_dev -> reverts aggregate to gardening only (onsite, no location)
        del_res = self.client.delete(
            reverse("me-worker-skill-delete", args=[web_dev.id])
        )
        self.assertEqual(del_res.status_code, status.HTTP_200_OK)
        self.assertEqual(del_res.data["worker_profile"]["skill_ids"], [gardening.id])
        self.assertEqual(del_res.data["worker_profile"]["work_modes"], ["onsite"])
        self.assertIsNone(del_res.data["worker_profile"]["location"])

    def test_four_credential_types_and_peer_endorsement_workflow(self):
        web_dev = SkillCategory.objects.get(pk=19)
        other_skill = SkillCategory.objects.get(pk=13)
        credentials_url = reverse("me-credentials")
        verifications_url = reverse("me-credential-verifications")

        endorser = User.objects.create_user(
            username="pro_endorser",
            phone="09127771122",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )
        Profile.objects.update_or_create(
            user=endorser,
            defaults={"full_name": "مهندس تاییدکننده", "is_completed": True},
        )
        endorser_wp, _ = WorkerProfile.objects.update_or_create(
            user=endorser,
            defaults={"work_modes": ["remote"]},
        )

        # Setup requester (self.user)
        self._authenticate(self.user)
        self.client.post(
            reverse("me-worker-skills"),
            {"skill_id": web_dev.id, "work_modes": ["remote"]},
            format="json",
        )

        # Tracking code missing fails for registry-based methods (options 1..3)
        bad_uni = self.client.post(
            credentials_url,
            {"skill_id": web_dev.id, "credential_type": "university_degree", "tracking_code": ""},
            format="json",
        )
        self.assertEqual(bad_uni.status_code, status.HTTP_400_BAD_REQUEST)

        # Option 3 (technical_cert) with tracking_code succeeds without title or image
        tech_res = self.client.post(
            credentials_url,
            {
                "skill_id": web_dev.id,
                "credential_type": "technical_cert",
                "tracking_code": "TVTO-998877",
            },
            format="json",
        )
        self.assertEqual(tech_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(tech_res.data["verification_status"], "verified")
        self.assertEqual(tech_res.data["tracking_code"], "TVTO-998877")

        # Option 4 (peer_endorsement) must fail if target user lacks skill OR verified credential
        no_skill_req = self.client.post(
            credentials_url,
            {
                "skill_id": web_dev.id,
                "credential_type": "peer_endorsement",
                "endorser_username": "pro_endorser",
            },
            format="json",
        )
        self.assertEqual(no_skill_req.status_code, status.HTTP_400_BAD_REQUEST)

        # Endorser has skill in other_skill only -> still ineligible for web_dev
        endorser_wp.skills.add(other_skill)
        endorser_wp.skills.add(web_dev)
        # Has web_dev skill, but NO verified credential yet -> still ineligible
        no_cred_req = self.client.post(
            credentials_url,
            {
                "skill_id": web_dev.id,
                "credential_type": "peer_endorsement",
                "endorser_username": "pro_endorser",
            },
            format="json",
        )
        self.assertEqual(no_cred_req.status_code, status.HTTP_400_BAD_REQUEST)

        # Give endorser a verified credential in web_dev -> now eligible!
        WorkerCredential.objects.create(
            user=endorser,
            skill=web_dev,
            kind=WorkerCredential.Kind.CERTIFICATE,
            credential_type=WorkerCredential.CredentialType.BUSINESS_LICENSE,
            tracking_code="BIZ-12345",
            title="پروانه کسب",
            verification_status=WorkerCredential.VerificationStatus.VERIFIED,
        )

        peer_req = self.client.post(
            credentials_url,
            {
                "skill_id": web_dev.id,
                "credential_type": "peer_endorsement",
                "endorser_username": "@pro_endorser",
            },
            format="json",
        )
        self.assertEqual(peer_req.status_code, status.HTTP_201_CREATED)
        self.assertEqual(peer_req.data["verification_status"], "pending")
        cred_id = peer_req.data["id"]

        # Endorser sees pending verification message and approves it
        self._authenticate(endorser)
        inbox = self.client.get(verifications_url)
        self.assertEqual(inbox.status_code, status.HTTP_200_OK)
        self.assertEqual(inbox.data["pending_count"], 1)
        self.assertEqual(inbox.data["results"][0]["id"], cred_id)
        self.assertEqual(inbox.data["results"][0]["skill_id"], web_dev.id)

        approve_res = self.client.post(
            reverse("me-credential-verification-respond", args=[cred_id]),
            {"decision": "approve"},
            format="json",
        )
        self.assertEqual(approve_res.status_code, status.HTTP_200_OK)
        self.assertEqual(approve_res.data["verification_status"], "verified")

        cred_obj = WorkerCredential.objects.get(pk=cred_id)
        self.assertEqual(cred_obj.verification_status, WorkerCredential.VerificationStatus.VERIFIED)

    def test_unified_work_case_video_progress_location_pishkar_and_employer_confirmation(self):
        web_dev = SkillCategory.objects.get(pk=19)
        employer = User.objects.create_user(
            username="emp_confirm_user",
            phone="09127770011",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )
        Profile.objects.update_or_create(
            user=employer,
            defaults={"full_name": "کارفرمای تاییدکننده", "is_completed": True},
        )

        self._authenticate(self.user)
        portfolio_url = reverse("me-portfolio")
        confirmations_url = reverse("me-work-case-confirmations")

        mp4_bytes = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41" + (b"\x00" * 32)
        video_file = SimpleUploadedFile("demo.mp4", mp4_bytes, content_type="video/mp4")

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                # Video work case without separate title -> auto-derives title from description
                res = self.client.post(
                    portfolio_url,
                    {
                        "kind": "portfolio",
                        "description": "طراحی و پیاده‌سازی داشبورد فروش آنلاین با React",
                        "video": video_file,
                        "skill_id": web_dev.id,
                        "progress_percent": 85,
                        "work_location_mode": "map",
                        "lat": "35.701000",
                        "lng": "51.402000",
                        "employer_username": "@emp_confirm_user",
                        "is_pishkar_project": "true",
                    },
                    format="multipart",
                )
                self.assertEqual(res.status_code, status.HTTP_201_CREATED)
                self.assertIsNotNone(res.data["video"])
                self.assertIsNone(res.data["image"])
                self.assertEqual(res.data["skill_id"], web_dev.id)
                self.assertEqual(res.data["skill_name"], web_dev.name)
                self.assertEqual(res.data["progress_percent"], 85)
                self.assertEqual(res.data["work_location_mode"], "map")
                self.assertTrue(res.data["is_pishkar_project"])
                self.assertEqual(res.data["employer_confirmation_status"], "pending")
                work_id = res.data["id"]

                # Remote work case strips lat/lng cleanly
                remote_res = self.client.post(
                    portfolio_url,
                    {
                        "kind": "portfolio",
                        "description": "ساخت ربات تستی از راه دور",
                        "work_location_mode": "remote",
                        "lat": "35.7",
                        "lng": "51.4",
                        "progress_percent": 100,
                        "is_pishkar_project": False,
                    },
                    format="json",
                )
                self.assertEqual(remote_res.status_code, status.HTTP_201_CREATED)
                self.assertIsNone(remote_res.data["lat"])
                self.assertIsNone(remote_res.data["lng"])
                self.assertEqual(remote_res.data["employer_confirmation_status"], "none")

                # Employer receives notification in inbox and approves
                self._authenticate(employer)
                inbox = self.client.get(confirmations_url)
                self.assertEqual(inbox.status_code, status.HTTP_200_OK)
                self.assertEqual(inbox.data["pending_count"], 1)
                self.assertEqual(inbox.data["results"][0]["id"], work_id)

                approve_res = self.client.post(
                    reverse("me-work-case-confirmation-respond", args=[work_id]),
                    {"decision": "approve"},
                    format="json",
                )
                self.assertEqual(approve_res.status_code, status.HTTP_200_OK)
                self.assertEqual(approve_res.data["employer_confirmation_status"], "verified")

    def test_two_tier_follow_and_colleague_relationship_workflow(self):
        alice = User.objects.create_user(
            username="alice_net",
            phone="09121110001",
            password="StrongPassword!123",
            first_name="آلیس",
            last_name="محمدی",
            is_active=True,
            is_phone_verified=True,
        )
        bob = User.objects.create_user(
            username="bob_net",
            phone="09121110002",
            password="StrongPassword!123",
            first_name="بابک",
            last_name="رضایی",
            is_active=True,
            is_phone_verified=True,
        )

        follow_url = reverse("worker-follow", args=[bob.id])
        colleague_url = reverse("worker-colleague", args=[bob.id])
        public_bob_url = reverse("worker-public-profile", args=[bob.id])
        inbox_url = reverse("me-colleague-requests")

        # 1. Public follow (tier 1) does not make them colleagues
        self._authenticate(alice)
        follow_res = self.client.post(follow_url)
        self.assertEqual(follow_res.status_code, status.HTTP_200_OK)
        self.assertTrue(follow_res.data["is_following"])
        self.assertEqual(follow_res.data["followers_count"], 1)

        bob_prof = self.client.get(public_bob_url)
        self.assertEqual(bob_prof.status_code, status.HTTP_200_OK)
        self.assertTrue(bob_prof.data["is_following"])
        self.assertEqual(bob_prof.data["followers_count"], 1)
        self.assertEqual(bob_prof.data["colleague_status"], "none")
        self.assertEqual(bob_prof.data["colleagues_count"], 0)

        # 2. Colleague request (tier 2) sends specialized invitation
        req_res = self.client.post(colleague_url)
        self.assertEqual(req_res.status_code, status.HTTP_200_OK)
        self.assertEqual(req_res.data["colleague_status"], "pending_outgoing")
        self.assertIsNotNone(req_res.data["colleague_request_id"])
        self.assertEqual(req_res.data["colleagues_count"], 0)
        req_id = req_res.data["colleague_request_id"]

        # Bob sees pending incoming colleague request and Alice sees pending_incoming when viewing Bob? No, Bob views Alice:
        self._authenticate(bob)
        alice_prof = self.client.get(reverse("worker-public-profile", args=[alice.id]))
        self.assertEqual(alice_prof.status_code, status.HTTP_200_OK)
        self.assertEqual(alice_prof.data["colleague_status"], "pending_incoming")
        self.assertEqual(alice_prof.data["colleague_request_id"], req_id)

        inbox = self.client.get(inbox_url)
        self.assertEqual(inbox.status_code, status.HTTP_200_OK)
        self.assertEqual(inbox.data["pending_count"], 1)
        self.assertEqual(inbox.data["results"][0]["id"], req_id)
        self.assertEqual(inbox.data["results"][0]["requester_id"], alice.id)

        # Bob accepts colleague request
        accept_res = self.client.post(
            reverse("me-colleague-request-respond", args=[req_id]),
            {"decision": "approve"},
            format="json",
        )
        self.assertEqual(accept_res.status_code, status.HTTP_200_OK)
        self.assertEqual(accept_res.data["status"], "accepted")

        # Both now see colleagues_count == 1 and accepted status
        self._authenticate(alice)
        bob_prof_after = self.client.get(public_bob_url)
        self.assertEqual(bob_prof_after.data["colleague_status"], "accepted")
        self.assertEqual(bob_prof_after.data["colleagues_count"], 1)

        me_alice = self.client.get(reverse("me-profile"))
        self.assertEqual(me_alice.status_code, status.HTTP_200_OK)
        self.assertEqual(me_alice.data["colleagues_count"], 1)

        # Network endpoint lists followers / following / colleagues properly
        alice_net = self.client.get(reverse("me-network"))
        self.assertEqual(alice_net.status_code, status.HTTP_200_OK)
        self.assertEqual(len(alice_net.data["following"]), 1)
        self.assertEqual(alice_net.data["following"][0]["id"], bob.id)
        self.assertEqual(len(alice_net.data["colleagues"]), 1)
        self.assertEqual(alice_net.data["colleagues"][0]["id"], bob.id)
        self.assertEqual(alice_net.data["colleagues"][0]["colleague_status"], "accepted")

        # 3. Colleagues can send bidirectional job referrals / collaboration offers
        cat = SkillCategory.objects.get(pk=19)
        job_req = JobRequest.objects.create(
            employer=bob,
            category=cat,
            description="پروژه طراحی رابط کاربری جدید",
            work_mode="remote",
            work_modes=["remote"],
            workers_needed=2,
        )
        offer_res = self.client.post(
            reverse("me-colleague-offers"),
            {
                "recipient_id": bob.id,
                "offer_type": "team_collaboration",
                "job_request_id": job_req.id,
                "title": "همکاری در طراحی رابط کاربری",
                "message": "بخش طراحی رو من انجام می‌دم، توسعه با شما.",
            },
            format="json",
        )
        self.assertEqual(offer_res.status_code, status.HTTP_201_CREATED)
        offer_id = offer_res.data["id"]
        self.assertEqual(offer_res.data["direction"], "outgoing")
        self.assertEqual(offer_res.data["job_request_id"], job_req.id)

        # Bob receives offer and accepts it
        self._authenticate(bob)
        bob_offers = self.client.get(reverse("me-colleague-offers"))
        self.assertEqual(bob_offers.status_code, status.HTTP_200_OK)
        self.assertEqual(bob_offers.data["pending_count"], 1)
        self.assertEqual(bob_offers.data["results"][0]["direction"], "incoming")

        bob_accept_offer = self.client.post(
            reverse("me-colleague-offer-respond", args=[offer_id]),
            {"decision": "approve"},
            format="json",
        )
        self.assertEqual(bob_accept_offer.status_code, status.HTTP_200_OK)
        self.assertEqual(bob_accept_offer.data["status"], "accepted")

        # Bob sends a referral back to Alice (vice versa!)
        referral_res = self.client.post(
            reverse("me-colleague-offers"),
            {
                "recipient_id": alice.id,
                "offer_type": "job_referral",
                "title": "معرفی کار جدید هم‌حوزه",
                "message": "این کار دقیقاً به تخصص شما می‌خورد.",
            },
            format="json",
        )
        self.assertEqual(referral_res.status_code, status.HTTP_201_CREATED)

        # Removing colleague resets to none and blocks future offers until re-accepted
        self._authenticate(alice)
        del_res = self.client.delete(colleague_url)
        self.assertEqual(del_res.status_code, status.HTTP_200_OK)
        self.assertEqual(del_res.data["colleague_status"], "none")
        self.assertEqual(del_res.data["colleagues_count"], 0)

        blocked_offer = self.client.post(
            reverse("me-colleague-offers"),
            {
                "recipient_id": bob.id,
                "offer_type": "job_referral",
                "title": "ارسال تست بعد از قطع همکاری",
            },
            format="json",
        )
        self.assertEqual(blocked_offer.status_code, status.HTTP_400_BAD_REQUEST)
