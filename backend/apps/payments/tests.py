from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import StringIO

from django.core.cache import cache
from django.core.management import call_command
from django.db import IntegrityError, connections, transaction
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from apps.chat.models import Message, RoomMember, WorkRoom
from apps.chat.services import send_message
from apps.jobs.models import JobRequest
from apps.payments.models import (
    Dispute,
    PaymentRequest,
    Transaction,
    Wallet,
    WithdrawRequest,
    decrypt_iban,
)
from apps.payments.services.escrow import mark_withdraw_paid, resolve_dispute
from apps.payments.services.ledger import (
    InsufficientFundsError,
    get_or_create_platform_wallet,
    get_or_create_user_wallet,
    reconcile_wallets,
    record_transaction,
)
from apps.profiles.models import Profile, SkillCategory, WorkerProfile


def _create_verified_user(
    username: str,
    phone: str,
    role: str,
    *,
    skill: SkillCategory | None = None,
    full_name: str = "",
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
    profile.city = "تهران"
    profile.is_completed = True
    profile.save()
    if role == User.Role.WORKER:
        wp, _ = WorkerProfile.objects.get_or_create(user=user)
        wp.work_modes = ["onsite", "remote"]
        wp.save()
        if skill is not None:
            wp.skills.add(skill)
    return user


def _create_active_room(employer: User, worker: User, skill: SkillCategory) -> WorkRoom:
    job = JobRequest.objects.create(
        employer=employer,
        description="تعمیر و نصب تاسیسات کامل",
        category=skill,
        workers_needed=1,
        work_mode=JobRequest.WorkMode.WORKER_COMES,
        status=JobRequest.Status.MATCHED,
    )
    room = WorkRoom.objects.create(
        request=job,
        employer=employer,
        worker=worker,
        status=WorkRoom.Status.ACTIVE,
    )
    RoomMember.objects.create(room=room, user=employer)
    RoomMember.objects.create(room=room, user=worker)
    return room


class PaymentsAndEscrowTests(APITestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def setUp(self):
        cache.clear()
        self.skill = SkillCategory.objects.get(pk=19)
        self.employer = _create_verified_user(
            "pay_emp", "09124000001", User.Role.EMPLOYER, full_name="کارفرما پرداخت"
        )
        self.worker = _create_verified_user(
            "pay_wrk", "09124000002", User.Role.WORKER, skill=self.skill, full_name="نیروی پرداخت"
        )
        self.outsider = _create_verified_user(
            "pay_out", "09124000003", User.Role.WORKER, skill=self.skill, full_name="غریبه"
        )
        self.room = _create_active_room(self.employer, self.worker, self.skill)

    def _client(self, user: User) -> APIClient:
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {str(AccessToken.for_user(user))}")
        return c

    def _topup_user(self, user: User, amount: int, key: str):
        client = self._client(user)
        res = client.post(
            reverse("wallet-topup"),
            {"amount": amount},
            format="json",
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        cb = client.post(
            reverse("payment-callback"),
            {"authority": res.data["authority"], "status": "OK"},
            format="json",
        )
        self.assertEqual(cb.status_code, status.HTTP_200_OK)
        self.assertTrue(cb.data["success"])
        return res.data["authority"]

    def test_ledger_never_negative_and_reconciles(self):
        w = get_or_create_user_wallet(self.employer)
        record_transaction(
            wallet_id=w.id,
            amount=100000,
            tx_type=Transaction.Type.TOPUP,
            idempotency_key="unit:topup:1",
        )
        with self.assertRaises(InsufficientFundsError):
            record_transaction(
                wallet_id=w.id,
                amount=-150000,
                tx_type=Transaction.Type.WITHDRAW,
                idempotency_key="unit:withdraw:fail",
            )
        w.refresh_from_db()
        self.assertEqual(w.balance, 100000)

        # DB-level CheckConstraint prevents negative balance even on raw update
        with self.assertRaises(IntegrityError), transaction.atomic():
            Wallet.objects.filter(pk=w.id).update(balance=-10)

        self.assertEqual(reconcile_wallets(), [])
        out = StringIO()
        call_command("reconcile_wallets", stdout=out)
        self.assertIn("0 mismatches", out.getvalue())

    @override_settings(DEBUG=True)
    def test_idempotent_callback_and_tampered_gateway_amount_rejected(self):
        emp_client = self._client(self.employer)
        topup = emp_client.post(
            reverse("wallet-topup"),
            {"amount": 500000},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-topup-1",
        )
        self.assertEqual(topup.status_code, status.HTTP_201_CREATED)
        authority = topup.data["authority"]

        # Tampered amount must be rejected
        tampered = emp_client.post(
            reverse("payment-callback"),
            {"authority": authority, "status": "OK", "amount": 1000},
            format="json",
        )
        self.assertEqual(tampered.status_code, status.HTTP_400_BAD_REQUEST)

        # Two valid callbacks must credit wallet ONLY once
        cb1 = emp_client.post(
            reverse("payment-callback"),
            {"authority": authority, "status": "OK"},
            format="json",
        )
        cb2 = emp_client.post(
            reverse("payment-callback"),
            {"authority": authority, "status": "OK"},
            format="json",
        )
        self.assertEqual(cb1.status_code, status.HTTP_200_OK)
        self.assertEqual(cb2.status_code, status.HTTP_200_OK)

        emp_wallet = get_or_create_user_wallet(self.employer)
        self.assertEqual(emp_wallet.balance, 500000)
        self.assertEqual(
            Transaction.objects.filter(wallet=emp_wallet, type=Transaction.Type.TOPUP).count(),
            1,
        )

    @override_settings(DEBUG=True, PLATFORM_FEE_PERCENT=10, MIN_WITHDRAW_AMOUNT=50000)
    def test_full_deposit_and_final_escrow_flow_with_fee_and_withdraw(self):
        emp_client = self._client(self.employer)
        wrk_client = self._client(self.worker)
        out_client = self._client(self.outsider)

        # Top up employer wallet with 1,000,000 Toman
        self._topup_user(self.employer, 1000000, "flow-topup-1")

        # Worker requests 200,000 deposit
        dep_req = wrk_client.post(
            reverse("room-payment-request-create", args=[self.room.id]),
            {"kind": "deposit", "amount": 200000},
            format="json",
        )
        self.assertEqual(dep_req.status_code, status.HTTP_201_CREATED)
        dep_id = dep_req.data["id"]

        # Role guard: worker/outsider cannot fund; outsider cannot view room wallet
        self.assertEqual(
            wrk_client.post(
                reverse("payment-request-fund", args=[dep_id]),
                {},
                HTTP_IDEMPOTENCY_KEY="bad-wrk-fund",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            out_client.get(reverse("room-wallet-status", args=[self.room.id])).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Employer funds deposit (twice with same Idempotency-Key -> single hold)
        f1 = emp_client.post(
            reverse("payment-request-fund", args=[dep_id]),
            {},
            HTTP_IDEMPOTENCY_KEY="fund-dep-1",
        )
        f2 = emp_client.post(
            reverse("payment-request-fund", args=[dep_id]),
            {},
            HTTP_IDEMPOTENCY_KEY="fund-dep-1",
        )
        self.assertEqual(f1.status_code, status.HTTP_200_OK)
        self.assertEqual(f2.status_code, status.HTTP_200_OK)

        # Invalid state transition: employer cannot confirm arrival before worker marks arrived
        self.assertEqual(
            emp_client.post(
                reverse("room-confirm-arrival", args=[self.room.id]),
                {},
                HTTP_IDEMPOTENCY_KEY="arr-early",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Worker arrives -> employer confirms arrival -> 200,000 deposit released to worker
        self.assertEqual(
            wrk_client.post(reverse("room-arrived", args=[self.room.id]), {}).status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            emp_client.post(
                reverse("room-confirm-arrival", args=[self.room.id]),
                {},
                HTTP_IDEMPOTENCY_KEY="arr-ok",
            ).status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 200000)

        # Worker sets final agreed amount = 1,000,000 -> employer accepts & funds remainder (800,000)
        fin_req = wrk_client.post(
            reverse("room-payment-request-create", args=[self.room.id]),
            {"kind": "final", "amount": 1000000},
            format="json",
        )
        self.assertEqual(fin_req.status_code, status.HTTP_201_CREATED)
        fin_id = fin_req.data["id"]

        self.assertEqual(
            emp_client.post(reverse("payment-request-accept", args=[fin_id]), {}).status_code,
            status.HTTP_200_OK,
        )
        fund_fin = emp_client.post(
            reverse("payment-request-fund", args=[fin_id]),
            {},
            HTTP_IDEMPOTENCY_KEY="fund-fin-1",
        )
        self.assertEqual(fund_fin.status_code, status.HTTP_200_OK)
        self.assertEqual(fund_fin.data["funded_amount"], 800000)
        self.assertEqual(get_or_create_user_wallet(self.employer).balance, 0)

        # Invalid state transition: cannot release before worker marks done
        self.assertEqual(
            emp_client.post(
                reverse("room-release", args=[self.room.id]),
                {},
                HTTP_IDEMPOTENCY_KEY="rel-early",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Employer cannot call mark-done
        self.assertEqual(
            emp_client.post(reverse("room-mark-done", args=[self.room.id]), {}).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Worker marks done -> employer releases -> 10% of 1,000,000 = 100,000 fee, 700,000 to worker
        self.assertEqual(
            wrk_client.post(reverse("room-mark-done", args=[self.room.id]), {}).status_code,
            status.HTTP_200_OK,
        )
        rel_res = emp_client.post(
            reverse("room-release", args=[self.room.id]),
            {},
            HTTP_IDEMPOTENCY_KEY="rel-ok",
        )
        self.assertEqual(rel_res.status_code, status.HTTP_200_OK)
        self.assertEqual(rel_res.data["status"], WorkRoom.Status.COMPLETED)

        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 900000)
        self.assertEqual(get_or_create_platform_wallet().balance, 100000)

        # Worker creates withdrawal -> admin marks paid -> balance decreases cleanly
        wd_res = wrk_client.post(
            reverse("withdrawals-list-create"),
            {"amount": 300000, "iban": "IR120540102680020817909002"},
            format="json",
        )
        self.assertEqual(wd_res.status_code, status.HTTP_201_CREATED)
        wd = WithdrawRequest.objects.get(pk=wd_res.data["id"])
        self.assertEqual(wd.iban_masked, "IR12******************9002")
        self.assertEqual(decrypt_iban(wd.iban_encrypted), "IR120540102680020817909002")

        mark_withdraw_paid(withdraw_id=wd.id, note="واریز شبا انجام شد")
        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 600000)
        self.assertEqual(reconcile_wallets(), [])
        self.assertGreaterEqual(
            Message.objects.filter(room=self.room, kind=Message.Kind.SYSTEM).count(),
            5,
        )

    @override_settings(DEBUG=True)
    def test_cancel_before_start_refunds_escrow(self):
        emp_client = self._client(self.employer)
        wrk_client = self._client(self.worker)
        self._topup_user(self.employer, 400000, "cancel-topup")

        dep = wrk_client.post(
            reverse("room-payment-request-create", args=[self.room.id]),
            {"kind": "deposit", "amount": 150000},
            format="json",
        )
        emp_client.post(
            reverse("payment-request-fund", args=[dep.data["id"]]),
            {},
            HTTP_IDEMPOTENCY_KEY="cancel-fund",
        )
        self.assertEqual(get_or_create_user_wallet(self.employer).balance, 250000)

        cancel_res = emp_client.post(
            reverse("room-cancel", args=[self.room.id]),
            {},
            HTTP_IDEMPOTENCY_KEY="cancel-1",
        )
        self.assertEqual(cancel_res.status_code, status.HTTP_200_OK)
        self.assertEqual(cancel_res.data["status"], WorkRoom.Status.CANCELLED)
        self.assertEqual(get_or_create_user_wallet(self.employer).balance, 400000)
        self.assertEqual(reconcile_wallets(), [])

    @override_settings(DEBUG=True, FINAL_RELEASE_AUTO_HOURS=72, DEPOSIT_CONFIRM_TIMEOUT_HOURS=24)
    def test_auto_release_after_72h_and_deposit_expiry(self):
        emp_client = self._client(self.employer)
        wrk_client = self._client(self.worker)
        self._topup_user(self.employer, 600000, "auto-topup")

        # Room 1: final payment funded + marked done 73h ago -> auto-released
        fin = wrk_client.post(
            reverse("room-payment-request-create", args=[self.room.id]),
            {"kind": "final", "amount": 500000},
            format="json",
        )
        emp_client.post(
            reverse("payment-request-fund", args=[fin.data["id"]]),
            {},
            HTTP_IDEMPOTENCY_KEY="auto-fund",
        )
        wrk_client.post(reverse("room-mark-done", args=[self.room.id]), {})
        WorkRoom.objects.filter(pk=self.room.id).update(
            worker_marked_done_at=timezone.now() - timedelta(hours=73)
        )

        # Room 2: unfunded deposit expired past 24h -> cancelled
        other_worker = _create_verified_user(
            "pay_wrk2", "09124000004", User.Role.WORKER, skill=self.skill
        )
        room2 = _create_active_room(self.employer, other_worker, self.skill)
        dep2 = self._client(other_worker).post(
            reverse("room-payment-request-create", args=[room2.id]),
            {"kind": "deposit", "amount": 100000},
            format="json",
        )
        PaymentRequest.objects.filter(pk=dep2.data["id"]).update(
            expires_at=timezone.now() - timedelta(hours=1)
        )

        call_command("process_payment_timeouts")

        self.room.refresh_from_db()
        self.assertEqual(self.room.status, WorkRoom.Status.COMPLETED)
        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 500000)

        expired_dep = PaymentRequest.objects.get(pk=dep2.data["id"])
        self.assertEqual(expired_dep.status, PaymentRequest.Status.CANCELLED)
        self.assertEqual(reconcile_wallets(), [])

    @override_settings(DEBUG=True)
    def test_dispute_freezes_escrow_until_admin_split_resolution(self):
        emp_client = self._client(self.employer)
        wrk_client = self._client(self.worker)
        self._topup_user(self.employer, 500000, "disp-topup")

        fin = wrk_client.post(
            reverse("room-payment-request-create", args=[self.room.id]),
            {"kind": "final", "amount": 400000},
            format="json",
        )
        emp_client.post(
            reverse("payment-request-fund", args=[fin.data["id"]]),
            {},
            HTTP_IDEMPOTENCY_KEY="disp-fund",
        )

        # Open dispute -> status DISPUTED, funds frozen, messaging still works!
        disp_res = emp_client.post(
            reverse("room-dispute-create", args=[self.room.id]),
            {"reason": "عدم تطابق کیفیت کار", "description": "کار ناقص تحویل شده است."},
            format="json",
        )
        self.assertEqual(disp_res.status_code, status.HTTP_201_CREATED)

        pr = PaymentRequest.objects.get(pk=fin.data["id"])
        self.assertEqual(pr.status, PaymentRequest.Status.DISPUTED)

        # Chat still allowed during dispute
        chat_res = wrk_client.post(
            reverse("chat-room-messages", args=[self.room.id]),
            {"body": "برای رفع مشکل توضیح می‌دهم."},
            format="json",
        )
        self.assertEqual(chat_res.status_code, status.HTTP_201_CREATED)

        # Release blocked while dispute is open
        self.assertEqual(
            emp_client.post(
                reverse("room-release", args=[self.room.id]),
                {},
                HTTP_IDEMPOTENCY_KEY="disp-rel",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Admin resolves split: 250,000 to worker, 150,000 refunded to employer
        resolve_dispute(
            dispute_id=disp_res.data["id"],
            resolution=Dispute.Status.SPLIT,
            worker_amount=250000,
            note="توافق نسبی",
        )
        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 250000)
        self.assertEqual(get_or_create_user_wallet(self.employer).balance, 250000)
        self.assertEqual(reconcile_wallets(), [])

    def test_contact_and_id_masking_in_messages_with_logging(self):
        samples = [
            ("شماره من 09123456789 هست", "[شماره مخفی شد]"),
            ("تماس بگیرید ۰۹۱۲ ۳۴۵ ۶۷۸۹ ممنون", "[شماره مخفی شد]"),
            ("شماره 0912.345.6789 یا ۰۹۱۲.۳۴۵.۶۷۸۹", "[شماره مخفی شد]"),
            ("پیام بده به @my_telegram_id یا https://t.me/testuser", "[آیدی مخفی شد]"),
            ("لینک واتساپ wa.me/989123456789", "[لینک مخفی شد]"),
        ]
        with self.assertLogs("apps.chat.filters", level="WARNING") as cm:
            for raw, expected_token in samples:
                msg = send_message(room_id=self.room.id, sender=self.employer, body=raw)
                self.assertIn(expected_token, msg.body)
                self.assertNotIn("912", msg.body)
                self.assertNotIn("۹۱۲", msg.body)
                self.assertNotIn("@my_telegram_id", msg.body)
                self.assertNotIn("t.me/", msg.body)
        self.assertGreaterEqual(len(cm.output), len(samples))

        # Normal numeric amounts must NOT be masked
        clean_msg = send_message(
            room_id=self.room.id,
            sender=self.employer,
            body="مبلغ توافقی ۵۰۰٬۰۰۰ تومان یا 500000 تومان تایید است.",
        )
        self.assertIn("500000", clean_msg.body)
        self.assertNotIn("مخفی شد", clean_msg.body)


class ConcurrentPaymentTests(TransactionTestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def setUp(self):
        cache.clear()
        self.skill = SkillCategory.objects.get(pk=19)
        self.employer = _create_verified_user("conc_emp", "09125000001", User.Role.EMPLOYER)
        self.worker = _create_verified_user(
            "conc_wrk", "09125000002", User.Role.WORKER, skill=self.skill
        )
        self.room = _create_active_room(self.employer, self.worker, self.skill)

    @override_settings(DEBUG=True)
    def test_concurrent_fund_and_release_do_not_race(self):
        emp_wallet = get_or_create_user_wallet(self.employer)
        record_transaction(
            wallet_id=emp_wallet.id,
            amount=500000,
            tx_type=Transaction.Type.TOPUP,
            idempotency_key="conc-seed",
        )
        pr = PaymentRequest.objects.create(
            room=self.room,
            kind=PaymentRequest.Kind.FINAL,
            amount=500000,
            requested_by=self.worker,
        )
        emp_token = str(AccessToken.for_user(self.employer))

        def call_fund(idx: int):
            connections.close_all()
            c = APIClient()
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {emp_token}")
            return c.post(
                reverse("payment-request-fund", args=[pr.id]),
                {},
                HTTP_IDEMPOTENCY_KEY=f"conc-fund-{idx}",
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(call_fund, [1, 2]))

        self.assertEqual(sorted(statuses), [200, 400])
        emp_wallet.refresh_from_db()
        self.assertEqual(emp_wallet.balance, 0)

        WorkRoom.objects.filter(pk=self.room.id).update(worker_marked_done_at=timezone.now())

        def call_release(idx: int):
            connections.close_all()
            c = APIClient()
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {emp_token}")
            return c.post(
                reverse("room-release", args=[self.room.id]),
                {},
                HTTP_IDEMPOTENCY_KEY=f"conc-rel-{idx}",
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            rel_statuses = list(pool.map(call_release, [1, 2]))

        self.assertEqual(sorted(rel_statuses), [200, 400])
        self.assertEqual(get_or_create_user_wallet(self.worker).balance, 500000)
        self.assertEqual(reconcile_wallets(), [])
