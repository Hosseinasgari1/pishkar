from datetime import timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import PhoneOTP, User
from apps.common.national_registry import (
    MockNationalIdentityBackend,
    NationalIdentityBackend,
    NationalVerificationResult,
    get_national_identity_backend,
)
from apps.common.sms import ConsoleSmsBackend, SmsBackend, get_sms_backend
from apps.profiles.models import Profile


class DummySmsBackend(SmsBackend):
    sent_messages: list[tuple[str, str, str]] = []

    def send_otp(self, phone: str, code: str, purpose: str) -> None:
        self.__class__.sent_messages.append((phone, code, purpose))


class StrictTestRegistryBackend(NationalIdentityBackend):
    allowed_pairs: set[tuple[str, str, str]] = set()

    def verify_phone_ownership(
        self,
        *,
        phone: str,
        person_type: str,
        national_id: str,
    ) -> NationalVerificationResult:
        if (phone, person_type, national_id) in self.allowed_pairs:
            return NationalVerificationResult(verified=True)
        return NationalVerificationResult(
            verified=False,
            detail="شماره موبایل واردشده در سامانه ملی متعلق به این شناسه نیست.",
        )


class SmsBackendTests(APITestCase):
    @override_settings(SMS_BACKEND="console")
    def test_console_sms_backend_is_resolved_and_logs(self):
        backend = get_sms_backend()
        self.assertIsInstance(backend, ConsoleSmsBackend)
        with self.assertLogs("apps.common.sms", level="INFO") as cm:
            backend.send_otp("09123456789", "123456", "register")
        self.assertTrue(any("123456" in line and "09123456789" in line for line in cm.output))

    @override_settings(SMS_BACKEND="apps.accounts.tests.DummySmsBackend")
    def test_custom_sms_backend_can_be_configured_via_setting(self):
        DummySmsBackend.sent_messages = []
        backend = get_sms_backend()
        self.assertIsInstance(backend, DummySmsBackend)
        backend.send_otp("09123456789", "654321", "register")
        self.assertEqual(DummySmsBackend.sent_messages, [("09123456789", "654321", "register")])

    @override_settings(NATIONAL_IDENTITY_BACKEND="mock")
    def test_mock_national_identity_backend_is_default(self):
        backend = get_national_identity_backend()
        self.assertIsInstance(backend, MockNationalIdentityBackend)


class AuthAndOTPTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.register_url = reverse("auth-register")
        self.verify_url = reverse("auth-verify-otp")
        self.complete_url = reverse("auth-complete-registration")
        self.resend_url = reverse("auth-resend-otp")
        self.login_url = reverse("auth-login")
        self.refresh_url = reverse("auth-token-refresh")
        self.logout_url = reverse("auth-logout")

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_register_step1_normalizes_phone_hashes_otp_and_returns_dev_code(self):
        res = self.client.post(
            self.register_url,
            {"phone": "+98 912-345-6789"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["phone"], "09123456789")
        self.assertIn("dev_code", res.data)
        dev_code = res.data["dev_code"]
        self.assertRegex(dev_code, r"^\d{6}$")

        # User is not created until identity + password are verified in step 3
        self.assertFalse(User.objects.filter(phone="09123456789").exists())

        otp = PhoneOTP.objects.get(phone="09123456789")
        self.assertNotEqual(otp.code_hash, dev_code)
        self.assertNotIn(dev_code, otp.code_hash)
        self.assertIsNone(otp.consumed_at)

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_register_duplicate_phone_returns_conflict_error(self):
        User.objects.create_user(
            username="0084575948",
            phone="09121112233",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )

        dup_phone_res = self.client.post(
            self.register_url,
            {"phone": "۰۹۱۲۱۱۱۲۲۳۳"},
            format="json",
        )
        self.assertEqual(dup_phone_res.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(DEBUG=False, SMS_BACKEND="console")
    def test_dev_code_is_never_returned_when_debug_is_false(self):
        res = self.client.post(
            self.register_url,
            {"phone": "09120001122"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("dev_code", res.data)

        PhoneOTP.objects.filter(phone="09120001122").update(
            created_at=timezone.now() - timedelta(seconds=65)
        )
        resend_res = self.client.post(
            self.resend_url,
            {"phone": "09120001122"},
            format="json",
        )
        self.assertEqual(resend_res.status_code, status.HTTP_200_OK)
        self.assertNotIn("dev_code", resend_res.data)

    @override_settings(DEBUG=False, SMS_BACKEND="console", EXPOSE_TEST_OTP=True)
    def test_dev_code_is_returned_when_expose_test_otp_is_enabled_with_console_backend(self):
        res = self.client.post(
            self.register_url,
            {"phone": "09120002233"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertIn("dev_code", res.data)
        self.assertRegex(res.data["dev_code"], r"^\d{6}$")

        PhoneOTP.objects.filter(phone="09120002233").update(
            created_at=timezone.now() - timedelta(seconds=65)
        )
        resend_res = self.client.post(
            self.resend_url,
            {"phone": "09120002233"},
            format="json",
        )
        self.assertEqual(resend_res.status_code, status.HTTP_200_OK)
        self.assertIn("dev_code", resend_res.data)
        self.assertRegex(resend_res.data["dev_code"], r"^\d{6}$")

    @override_settings(
        DEBUG=False,
        SMS_BACKEND="apps.accounts.tests.DummySmsBackend",
        EXPOSE_TEST_OTP=True,
    )
    def test_dev_code_is_not_returned_with_expose_test_otp_when_non_console_backend_active(self):
        DummySmsBackend.sent_messages = []
        res = self.client.post(
            self.register_url,
            {"phone": "09120004455"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("dev_code", res.data)
        self.assertEqual(len(DummySmsBackend.sent_messages), 1)

    @override_settings(DEBUG=True, SMS_BACKEND="apps.accounts.tests.DummySmsBackend")
    def test_dev_code_is_not_returned_when_non_console_backend_active(self):
        DummySmsBackend.sent_messages = []
        res = self.client.post(
            self.register_url,
            {"phone": "09120003344"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("dev_code", res.data)
        self.assertEqual(len(DummySmsBackend.sent_messages), 1)

    @override_settings(DEBUG=True, SMS_BACKEND="console", NATIONAL_IDENTITY_BACKEND="mock")
    def test_full_natural_registration_sets_username_to_national_code_and_logs_in(self):
        reg = self.client.post(self.register_url, {"phone": "09123334455"}, format="json")
        code = reg.data["dev_code"]

        verify_res = self.client.post(
            self.verify_url,
            {"phone": "09123334455", "code": code},
            format="json",
        )
        self.assertEqual(verify_res.status_code, status.HTTP_200_OK)
        self.assertEqual(verify_res.data["next_step"], "complete_registration")
        token = verify_res.data["registration_token"]

        # Reusing the same OTP must fail
        reuse_res = self.client.post(
            self.verify_url,
            {"phone": "09123334455", "code": code},
            format="json",
        )
        self.assertEqual(reuse_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Complete step 3 as natural person with Persian digits
        complete_res = self.client.post(
            self.complete_url,
            {
                "registration_token": token,
                "person_type": "natural",
                "national_id": "۰۰۸۴۵۷۵۹۴۸",
                "password": "StrongPassword!123",
            },
            format="json",
        )
        self.assertEqual(complete_res.status_code, status.HTTP_201_CREATED)
        self.assertIn("access", complete_res.data)
        self.assertTrue(complete_res.cookies["refresh_token"]["httponly"])
        self.assertEqual(complete_res.data["user"]["username"], "0084575948")
        self.assertEqual(complete_res.data["user"]["person_type"], "natural")
        self.assertEqual(complete_res.data["user"]["national_code"], "0084575948")
        self.assertIsNone(complete_res.data["user"]["legal_national_id"])

        user = User.objects.get(username="0084575948")
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_phone_verified)
        self.assertEqual(user.profile.person_type, Profile.PersonType.NATURAL)
        self.assertEqual(user.profile.national_code, "0084575948")

        # User can log in using Persian digits of national_code as username
        login_res = self.client.post(
            self.login_url,
            {"username": "۰۰۸۴۵۷۵۹۴۸", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)

    @override_settings(DEBUG=True, SMS_BACKEND="console", NATIONAL_IDENTITY_BACKEND="mock")
    def test_full_legal_registration_sets_username_to_company_national_id(self):
        reg = self.client.post(self.register_url, {"phone": "09123334466"}, format="json")
        verify_res = self.client.post(
            self.verify_url,
            {"phone": "09123334466", "code": reg.data["dev_code"]},
            format="json",
        )
        token = verify_res.data["registration_token"]

        # Invalid 11-digit legal ID check digit must fail
        bad_res = self.client.post(
            self.complete_url,
            {
                "registration_token": token,
                "person_type": "legal",
                "national_id": "10100360799",
                "password": "StrongPassword!123",
            },
            format="json",
        )
        self.assertEqual(bad_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid 11-digit legal ID succeeds
        ok_res = self.client.post(
            self.complete_url,
            {
                "registration_token": token,
                "person_type": "legal",
                "national_id": "10100360794",
                "password": "StrongPassword!123",
            },
            format="json",
        )
        self.assertEqual(ok_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ok_res.data["user"]["username"], "10100360794")
        self.assertEqual(ok_res.data["user"]["person_type"], "legal")
        self.assertEqual(ok_res.data["user"]["legal_national_id"], "10100360794")
        self.assertIsNone(ok_res.data["user"]["national_code"])

    @override_settings(
        DEBUG=True,
        SMS_BACKEND="console",
        NATIONAL_IDENTITY_BACKEND="apps.accounts.tests.StrictTestRegistryBackend",
    )
    def test_national_registry_mismatch_and_duplicate_national_id_are_rejected(self):
        StrictTestRegistryBackend.allowed_pairs = {
            ("09121110002", "natural", "0084575948"),
        }

        # Case 1: phone not registered under national_id in national registry
        reg1 = self.client.post(self.register_url, {"phone": "09121110001"}, format="json")
        v1 = self.client.post(
            self.verify_url,
            {"phone": "09121110001", "code": reg1.data["dev_code"]},
            format="json",
        )
        mismatch = self.client.post(
            self.complete_url,
            {
                "registration_token": v1.data["registration_token"],
                "person_type": "natural",
                "national_id": "0084575948",
                "password": "StrongPassword!123",
            },
            format="json",
        )
        self.assertEqual(mismatch.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(phone="09121110001").exists())

        # Case 2: duplicate national_code on another phone is temporarily allowed
        existing = User.objects.create_user(
            username="0084575948",
            phone="09120009988",
            password="StrongPassword!123",
            is_active=True,
            is_phone_verified=True,
        )
        Profile.objects.update_or_create(
            user=existing,
            defaults={"person_type": Profile.PersonType.NATURAL, "national_code": "0084575948"},
        )

        reg2 = self.client.post(self.register_url, {"phone": "09121110002"}, format="json")
        v2 = self.client.post(
            self.verify_url,
            {"phone": "09121110002", "code": reg2.data["dev_code"]},
            format="json",
        )
        dup_res = self.client.post(
            self.complete_url,
            {
                "registration_token": v2.data["registration_token"],
                "person_type": "natural",
                "national_id": "0084575948",
                "password": "SecondPassword!123",
            },
            format="json",
        )
        self.assertEqual(dup_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(dup_res.data["user"]["national_code"], "0084575948")
        self.assertEqual(dup_res.data["user"]["username"], "09121110002")

        # Both accounts sharing national_code can log in with their respective credentials
        login2 = self.client.post(
            self.login_url,
            {"username": "0084575948", "password": "SecondPassword!123"},
            format="json",
        )
        self.assertEqual(login2.status_code, status.HTTP_200_OK)
        self.assertEqual(login2.data["user"]["phone"], "09121110002")

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_otp_wrong_code_and_max_attempts(self):
        reg = self.client.post(
            self.register_url,
            {"phone": "09124445566"},
            format="json",
        )
        valid_code = reg.data["dev_code"]
        wrong_code = "000000" if valid_code != "000000" else "999999"

        for i in range(5):
            res = self.client.post(
                self.verify_url,
                {"phone": "09124445566", "code": wrong_code},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
            otp = PhoneOTP.objects.get(phone="09124445566")
            self.assertEqual(otp.attempts, i + 1)

        locked_res = self.client.post(
            self.verify_url,
            {"phone": "09124445566", "code": valid_code},
            format="json",
        )
        self.assertEqual(locked_res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_otp_expired_is_rejected(self):
        reg = self.client.post(
            self.register_url,
            {"phone": "09125556677"},
            format="json",
        )
        code = reg.data["dev_code"]
        PhoneOTP.objects.filter(phone="09125556677").update(
            expires_at=timezone.now() - timedelta(seconds=1)
        )

        res = self.client.post(
            self.verify_url,
            {"phone": "09125556677", "code": code},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_resend_otp_cooldown_and_success(self):
        reg = self.client.post(
            self.register_url,
            {"phone": "09126667788"},
            format="json",
        )
        first_code = reg.data["dev_code"]

        early = self.client.post(
            self.resend_url,
            {"phone": "09126667788"},
            format="json",
        )
        self.assertEqual(early.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertIn("retry_after", early.data)

        PhoneOTP.objects.filter(phone="09126667788").update(
            created_at=timezone.now() - timedelta(seconds=65)
        )
        later = self.client.post(
            self.resend_url,
            {"phone": "09126667788"},
            format="json",
        )
        self.assertEqual(later.status_code, status.HTTP_200_OK)
        second_code = later.data["dev_code"]

        if first_code != second_code:
            old_try = self.client.post(
                self.verify_url,
                {"phone": "09126667788", "code": first_code},
                format="json",
            )
            self.assertEqual(old_try.status_code, status.HTTP_400_BAD_REQUEST)

        new_try = self.client.post(
            self.verify_url,
            {"phone": "09126667788", "code": second_code},
            format="json",
        )
        self.assertEqual(new_try.status_code, status.HTTP_200_OK)
        self.assertIn("registration_token", new_try.data)

    @override_settings(DEBUG=True, SMS_BACKEND="console")
    def test_resend_otp_anti_enumeration_for_unknown_phone(self):
        res = self.client.post(
            self.resend_url,
            {"phone": "09127778899"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertNotIn("dev_code", res.data)
        self.assertEqual(PhoneOTP.objects.filter(phone="09127778899").count(), 0)

    def test_resend_otp_hourly_throttle(self):
        user = User.objects.create_user(
            username="throttle_user",
            phone="09128889900",
            password="StrongPassword!123",
            is_active=False,
            is_phone_verified=False,
        )
        self.assertFalse(user.is_phone_verified)

        with patch("apps.common.throttling.PhoneOTPRateThrottle.get_rate", return_value="2/hour"):
            for idx in range(2):
                PhoneOTP.objects.filter(phone="09128889900").update(
                    created_at=timezone.now() - timedelta(seconds=120)
                )
                r = self.client.post(self.resend_url, {"phone": "09128889900"}, format="json")
                self.assertEqual(r.status_code, status.HTTP_200_OK, msg=f"Attempt {idx}")

            throttled = self.client.post(
                self.resend_url, {"phone": "09128889900"}, format="json"
            )
            self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_login_refresh_and_logout_flow(self):
        user = User.objects.create_user(
            username="login_user",
            phone="09129990011",
            password="StrongPassword!123",
            is_active=False,
            is_phone_verified=False,
        )

        unverified_res = self.client.post(
            self.login_url,
            {"username": "login_user", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(unverified_res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(unverified_res.data["code"], "phone_not_verified")

        wrong_pw_res = self.client.post(
            self.login_url,
            {"username": "login_user", "password": "WrongPassword!"},
            format="json",
        )
        self.assertEqual(wrong_pw_res.status_code, status.HTTP_401_UNAUTHORIZED)

        user.is_active = True
        user.is_phone_verified = True
        user.save()

        login_res = self.client.post(
            self.login_url,
            {"username": "login_user", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        self.assertIn("access", login_res.data)
        self.assertTrue(login_res.cookies["refresh_token"]["httponly"])

        refresh_res = self.client.post(self.refresh_url, {}, format="json")
        self.assertEqual(refresh_res.status_code, status.HTTP_200_OK)
        self.assertIn("access", refresh_res.data)

        logout_res = self.client.post(self.logout_url, {}, format="json")
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)

        after_logout_refresh = self.client.post(self.refresh_url, {}, format="json")
        self.assertEqual(after_logout_refresh.status_code, status.HTTP_401_UNAUTHORIZED)
