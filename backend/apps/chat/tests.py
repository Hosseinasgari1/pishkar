from datetime import timedelta
from io import BytesIO
import tempfile
from unittest.mock import patch

from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from PIL import Image
from rest_framework import status
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from apps.chat.models import Message, RoomMember, Workshop, WorkRoom
from apps.jobs.models import JobInvite, JobRequest
from apps.profiles.models import (
    ColleagueConnection,
    Profile,
    SkillCategory,
    WorkerProfile,
)
from config.asgi import application


def _make_png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (24, 24), color="teal").save(buf, format="PNG")
    return buf.getvalue()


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
        wp.work_modes = ["remote", "onsite"]
        wp.save()
        if skill is not None:
            wp.skills.add(skill)
    return user


class ChatRestAndWorkflowTests(APITestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def setUp(self):
        cache.clear()
        self.skill = SkillCategory.objects.get(pk=19)
        self.employer = _create_verified_user(
            "chat_emp", "09121110001", User.Role.EMPLOYER, full_name="کارفرما"
        )
        self.outsider = _create_verified_user(
            "chat_outsider", "09121110002", User.Role.WORKER, skill=self.skill, full_name="کاربر بیرونی"
        )
        self.workers = [
            _create_verified_user(
                f"chat_wrk_{i}",
                f"0912222000{i}",
                User.Role.WORKER,
                skill=self.skill,
                full_name=f"نیروی {i}",
            )
            for i in range(1, 5)
        ]

    def _auth_client(self, user: User) -> APIClient:
        client = APIClient()
        token = str(AccessToken.for_user(user))
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def _create_and_match(self, workers_needed: int, chosen_count: int):
        emp_client = self._auth_client(self.employer)
        req_res = emp_client.post(
            reverse("job-request-list-create"),
            {
                "description": "طراحی سایت فروشگاهی پیشرفته",
                "category": self.skill.id,
                "workers_needed": workers_needed,
                "work_mode": "remote",
            },
            format="json",
        )
        self.assertEqual(req_res.status_code, status.HTTP_201_CREATED)
        req_id = req_res.data["id"]

        emp_client.post(reverse("job-request-search", args=[req_id]))

        # Let 3 invited workers (and 4th via explore if needed) accept
        for w in self.workers[: max(3, chosen_count)]:
            inv = JobInvite.objects.filter(request_id=req_id, worker=w).first()
            w_client = self._auth_client(w)
            if inv is not None:
                w_client.post(reverse("worker-invite-accept", args=[inv.id]))
            else:
                w_client.post(reverse("job-apply", args=[req_id]))

        chosen_ids = [w.id for w in self.workers[:chosen_count]]
        sel_res = emp_client.post(
            reverse("job-request-select", args=[req_id]),
            {"worker_ids": chosen_ids},
            format="json",
        )
        self.assertEqual(sel_res.status_code, status.HTTP_200_OK)
        return req_id, chosen_ids, emp_client, sel_res

    def test_select_one_worker_creates_single_room_without_workshop_and_is_idempotent(self):
        req_id, chosen_ids, emp_client, sel_res = self._create_and_match(1, 1)

        self.assertEqual(Workshop.objects.filter(request_id=req_id).count(), 0)
        rooms = list(WorkRoom.objects.filter(request_id=req_id))
        self.assertEqual(len(rooms), 1)
        self.assertIsNone(rooms[0].workshop)
        self.assertEqual(sel_res.data["room_id"], rooms[0].id)
        self.assertIsNone(sel_res.data["workshop_id"])

        # Initial system message exists
        self.assertEqual(
            Message.objects.filter(room=rooms[0], kind=Message.Kind.SYSTEM).count(),
            1,
        )

        # Re-calling select with same worker_ids must be idempotent (no duplicate rooms/messages)
        retry_res = emp_client.post(
            reverse("job-request-select", args=[req_id]),
            {"worker_ids": chosen_ids},
            format="json",
        )
        self.assertEqual(retry_res.status_code, status.HTTP_200_OK)
        self.assertEqual(WorkRoom.objects.filter(request_id=req_id).count(), 1)
        self.assertEqual(
            Message.objects.filter(room=rooms[0], kind=Message.Kind.SYSTEM).count(),
            1,
        )

    def test_select_three_workers_creates_workshop_and_isolates_worker_rooms(self):
        req_id, chosen_ids, emp_client, sel_res = self._create_and_match(3, 3)

        self.assertEqual(Workshop.objects.filter(request_id=req_id).count(), 1)
        workshop = Workshop.objects.get(request_id=req_id)
        self.assertEqual(sel_res.data["workshop_id"], workshop.id)
        rooms = list(WorkRoom.objects.filter(request_id=req_id).order_by("id"))
        self.assertEqual(len(rooms), 3)
        self.assertTrue(all(r.workshop_id == workshop.id for r in rooms))

        # Employer can view workshop and sees all 3 rooms
        ws_res = emp_client.get(reverse("chat-workshop-detail", args=[workshop.id]))
        self.assertEqual(ws_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(ws_res.data["rooms"]), 3)

        # Worker 1 only sees their own room, cannot view workshop or Worker 2's room
        w1 = self.workers[0]
        w1_client = self._auth_client(w1)
        w1_rooms = w1_client.get(reverse("chat-room-list"))
        self.assertEqual(w1_rooms.status_code, status.HTTP_200_OK)
        self.assertEqual(len(w1_rooms.data), 1)
        self.assertEqual(w1_rooms.data[0]["counterpart"]["id"], self.employer.id)
        self.assertNotIn("phone", str(w1_rooms.data))

        other_room = [r for r in rooms if r.worker_id != w1.id][0]
        self.assertEqual(
            w1_client.get(reverse("chat-room-detail", args=[other_room.id])).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            w1_client.get(reverse("chat-workshop-detail", args=[workshop.id])).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Non-member outsider is rejected everywhere
        out_client = self._auth_client(self.outsider)
        self.assertEqual(
            out_client.get(reverse("chat-room-detail", args=[rooms[0].id])).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            out_client.get(reverse("chat-room-messages", args=[rooms[0].id])).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            out_client.post(
                reverse("chat-room-messages", args=[rooms[0].id]),
                {"body": "سلام"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_closed_room_blocks_sending_but_allows_reading(self):
        req_id, _, emp_client, _ = self._create_and_match(1, 1)
        room = WorkRoom.objects.get(request_id=req_id)

        for closed_status in (WorkRoom.Status.CANCELLED, WorkRoom.Status.COMPLETED):
            room.status = closed_status
            room.save(update_fields=["status"])

            send_res = emp_client.post(
                reverse("chat-room-messages", args=[room.id]),
                {"body": "پیام جدید"},
                format="json",
            )
            self.assertEqual(send_res.status_code, status.HTTP_400_BAD_REQUEST)

            read_res = emp_client.get(reverse("chat-room-messages", args=[room.id]))
            self.assertEqual(read_res.status_code, status.HTTP_200_OK)

    def test_unread_count_resets_after_mark_read_and_rate_limit_enforced(self):
        req_id, _, emp_client, _ = self._create_and_match(1, 1)
        room = WorkRoom.objects.get(request_id=req_id)
        wrk_client = self._auth_client(self.workers[0])

        # Initial system message is unread for both initially
        unread_before = wrk_client.get(reverse("chat-unread-count"))
        self.assertEqual(unread_before.status_code, status.HTTP_200_OK)
        self.assertEqual(unread_before.data["unread_count"], 1)

        # Employer sends 2 messages
        for text in ("سلام", "شروع کنیم"):
            r = emp_client.post(
                reverse("chat-room-messages", args=[room.id]),
                {"body": text},
                format="json",
            )
            self.assertEqual(r.status_code, status.HTTP_201_CREATED)

        unread_after_send = wrk_client.get(reverse("chat-unread-count"))
        self.assertEqual(unread_after_send.data["unread_count"], 3)

        mark_res = wrk_client.post(reverse("chat-room-read", args=[room.id]), {}, format="json")
        self.assertEqual(mark_res.status_code, status.HTTP_200_OK)
        self.assertEqual(mark_res.data["unread_count"], 0)
        self.assertEqual(mark_res.data["total_unread_count"], 0)

        # Rate limit: 30/min enforced
        cache.clear()
        with override_settings(CHAT_MESSAGE_RATE_LIMIT=3):
            for i in range(3):
                ok = emp_client.post(
                    reverse("chat-room-messages", args=[room.id]),
                    {"body": f"msg {i}"},
                    format="json",
                )
                self.assertEqual(ok.status_code, status.HTTP_201_CREATED)
            blocked = emp_client.post(
                reverse("chat-room-messages", args=[room.id]),
                {"body": "msg 4"},
                format="json",
            )
            self.assertEqual(blocked.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_attachment_validation_uuid_storage_and_private_download(self):
        req_id, _, emp_client, _ = self._create_and_match(1, 1)
        room = WorkRoom.objects.get(request_id=req_id)
        wrk_client = self._auth_client(self.workers[0])
        out_client = self._auth_client(self.outsider)
        upload_url = reverse("chat-room-attachments", args=[room.id])

        with tempfile.TemporaryDirectory() as media_dir:
            with override_settings(MEDIA_ROOT=media_dir):
                # Reject forged extension (.pdf containing executable/plain text)
                bad_pdf = SimpleUploadedFile(
                    "malware.pdf", b"not a real pdf", content_type="application/pdf"
                )
                self.assertEqual(
                    emp_client.post(upload_url, {"file": bad_pdf}, format="multipart").status_code,
                    status.HTTP_400_BAD_REQUEST,
                )

                # Reject oversized image (>5MB)
                with patch("apps.chat.media.MAX_IMAGE_SIZE_BYTES", 10):
                    big_img = SimpleUploadedFile(
                        "big.png", _make_png_bytes(), content_type="image/png"
                    )
                    self.assertEqual(
                        emp_client.post(upload_url, {"file": big_img}, format="multipart").status_code,
                        status.HTTP_400_BAD_REQUEST,
                    )

                # Upload valid PNG & valid PDF
                good_img = SimpleUploadedFile(
                    "secret_design.png", _make_png_bytes(), content_type="image/png"
                )
                img_res = emp_client.post(upload_url, {"file": good_img}, format="multipart")
                self.assertEqual(img_res.status_code, status.HTTP_201_CREATED)
                self.assertEqual(img_res.data["kind"], "image")
                self.assertNotIn("secret_design", img_res.data["attachment_url"])

                good_pdf = SimpleUploadedFile(
                    "contract.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", content_type="application/pdf"
                )
                pdf_res = emp_client.post(upload_url, {"file": good_pdf}, format="multipart")
                self.assertEqual(pdf_res.status_code, status.HTTP_201_CREATED)
                self.assertEqual(pdf_res.data["kind"], "file")

                # Worker member can download via private endpoint
                dl_url = reverse(
                    "chat-attachment-download",
                    kwargs={"pk": room.id, "mid": img_res.data["id"]},
                )
                dl_res1 = wrk_client.get(dl_url)
                self.assertEqual(dl_res1.status_code, status.HTTP_200_OK)
                dl_res1.close()

                # Signed URL returned in response works without header (for <img> tags)
                anon_client = APIClient()
                dl_res2 = anon_client.get(img_res.data["attachment_url"])
                self.assertEqual(dl_res2.status_code, status.HTTP_200_OK)
                dl_res2.close()

                # Outsider authenticated download is always rejected (even with token)
                self.assertEqual(out_client.get(dl_url).status_code, status.HTTP_403_FORBIDDEN)
                self.assertEqual(
                    out_client.get(img_res.data["attachment_url"]).status_code,
                    status.HTTP_403_FORBIDDEN,
                )


class ChatWebSocketTests(TransactionTestCase):
    fixtures = ["skill_categories.json", "job_categories.json"]

    def setUp(self):
        cache.clear()
        self.skill = SkillCategory.objects.get(pk=19)
        self.employer = _create_verified_user(
            "ws_emp", "09123330001", User.Role.EMPLOYER, full_name="کارفرمای وب‌سوکت"
        )
        self.worker = _create_verified_user(
            "ws_wrk", "09123330002", User.Role.WORKER, skill=self.skill, full_name="نیروی وب‌سوکت"
        )
        self.outsider = _create_verified_user(
            "ws_out", "09123330003", User.Role.WORKER, skill=self.skill, full_name="ناشناس"
        )
        self.job_request = JobRequest.objects.create(
            employer=self.employer,
            description="نصب دوربین مداربسته",
            category=self.skill,
            workers_needed=1,
            work_mode=JobRequest.WorkMode.WORKER_COMES,
            status=JobRequest.Status.MATCHED,
        )
        self.room = WorkRoom.objects.create(
            request=self.job_request,
            employer=self.employer,
            worker=self.worker,
            status=WorkRoom.Status.ACTIVE,
        )
        RoomMember.objects.create(room=self.room, user=self.employer)
        RoomMember.objects.create(room=self.room, user=self.worker)

    def test_websocket_rejects_invalid_expired_and_non_member_tokens(self):
        async def run():
            # Invalid token -> rejected
            bad_comm = WebsocketCommunicator(
                application, f"/ws/rooms/{self.room.id}/?token=not-a-jwt"
            )
            connected, _ = await bad_comm.connect()
            self.assertFalse(connected)

            # Expired token -> rejected
            expired_token = AccessToken.for_user(self.employer)
            expired_token.set_exp(lifetime=timedelta(seconds=-10))
            exp_comm = WebsocketCommunicator(
                application, f"/ws/rooms/{self.room.id}/?token={str(expired_token)}"
            )
            connected, _ = await exp_comm.connect()
            self.assertFalse(connected)

            # Non-member valid token -> rejected
            out_token = str(AccessToken.for_user(self.outsider))
            out_comm = WebsocketCommunicator(
                application, f"/ws/rooms/{self.room.id}/?token={out_token}"
            )
            connected, _ = await out_comm.connect()
            self.assertFalse(connected)

        async_to_sync(run)()

    def test_websocket_and_rest_broadcast_messages_between_members(self):
        emp_token = str(AccessToken.for_user(self.employer))
        wrk_token = str(AccessToken.for_user(self.worker))

        async def run():
            emp_comm = WebsocketCommunicator(
                application, f"/ws/rooms/{self.room.id}/?token={emp_token}"
            )
            wrk_comm = WebsocketCommunicator(
                application, f"/ws/rooms/{self.room.id}/?token={wrk_token}"
            )
            wrk_me_comm = WebsocketCommunicator(
                application, f"/ws/me/?token={wrk_token}"
            )

            ok1, _ = await emp_comm.connect()
            ok2, _ = await wrk_comm.connect()
            ok3, _ = await wrk_me_comm.connect()
            self.assertTrue(ok1 and ok2 and ok3)

            # Initial unread event on ws/me/
            init_me = await wrk_me_comm.receive_json_from()
            self.assertEqual(init_me["type"], "unread.update")

            # Employer sends message over WS -> Worker receives live over WS
            await emp_comm.send_json_to({"type": "message.send", "body": "سلام، ساعت ۴ آماده هستید؟"})
            ev_emp = await emp_comm.receive_json_from()
            ev_wrk = await wrk_comm.receive_json_from()
            self.assertEqual(ev_emp["type"], "message.new")
            self.assertEqual(ev_wrk["type"], "message.new")
            self.assertEqual(ev_wrk["message"]["body"], "سلام، ساعت ۴ آماده هستید؟")

            ev_me = await wrk_me_comm.receive_json_from()
            self.assertEqual(ev_me["type"], "unread.update")
            self.assertEqual(ev_me["unread_count"], 1)

            await emp_comm.disconnect()
            await wrk_comm.disconnect()
            await wrk_me_comm.disconnect()

        async_to_sync(run)()

        # REST message also persists and creates 2nd message in room
        emp_client = APIClient()
        emp_client.credentials(HTTP_AUTHORIZATION=f"Bearer {emp_token}")
        rest_res = emp_client.post(
            reverse("chat-room-messages", args=[self.room.id]),
            {"body": "پیام از REST"},
            format="json",
        )
        self.assertEqual(rest_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Message.objects.filter(room=self.room).count(), 2)


class SocialMessengerTests(APITestCase):
    fixtures = ["skill_categories.json"]

    def setUp(self):
        cache.clear()
        self.skill = SkillCategory.objects.get(pk=19)
        self.alice = _create_verified_user("soc_alice", "09128880001", User.Role.WORKER, skill=self.skill)
        self.bob = _create_verified_user("soc_bob", "09128880002", User.Role.WORKER, skill=self.skill)
        self.stranger = _create_verified_user("soc_stranger", "09128880003", User.Role.WORKER, skill=self.skill)

        ColleagueConnection.objects.create(
            requester=self.alice,
            recipient=self.bob,
            status=ColleagueConnection.Status.ACCEPTED,
        )

    def _auth(self, user: User):
        self.client.force_authenticate(user=user)

    def test_direct_group_and_virtual_company_strict_confirmation_workflow(self):
        self._auth(self.alice)

        # Stranger (non-colleague) cannot be added directly from contacts
        bad_direct = self.client.post(
            reverse("messenger-direct-start"),
            {"target_user_id": self.stranger.id},
            format="json",
        )
        self.assertEqual(bad_direct.status_code, status.HTTP_400_BAD_REQUEST)

        # 1. Direct chat with colleague succeeds and is idempotent
        direct_1 = self.client.post(
            reverse("messenger-direct-start"),
            {"target_user_id": self.bob.id},
            format="json",
        )
        self.assertEqual(direct_1.status_code, status.HTTP_201_CREATED)
        direct_id = direct_1.data["id"]

        direct_2 = self.client.post(
            reverse("messenger-direct-start"),
            {"target_user_id": self.bob.id},
            format="json",
        )
        self.assertEqual(direct_2.status_code, status.HTTP_200_OK)
        self.assertEqual(direct_2.data["id"], direct_id)

        # 2. Group chat adds colleague immediately (ACTIVE)
        grp_res = self.client.post(
            reverse("messenger-group-create"),
            {"title": "گروه طراحی", "member_ids": [self.bob.id]},
            format="json",
        )
        self.assertEqual(grp_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(grp_res.data["members_count"], 2)
        group_id = grp_res.data["id"]

        self._auth(self.bob)
        bob_channels = self.client.get(reverse("messenger-channel-list"))
        self.assertEqual(bob_channels.status_code, status.HTTP_200_OK)
        self.assertIn(group_id, [c["id"] for c in bob_channels.data])

        # 3. Virtual company requires skill_category_id and holds member as INVITED until approved
        self._auth(self.alice)
        missing_skill = self.client.post(
            reverse("messenger-company-create"),
            {"title": "شرکت مجازی نوآوران", "member_ids": [self.bob.id]},
            format="json",
        )
        self.assertEqual(missing_skill.status_code, status.HTTP_400_BAD_REQUEST)

        comp_res = self.client.post(
            reverse("messenger-company-create"),
            {
                "title": "شرکت مجازی نوآوران",
                "skill_category_id": self.skill.id,
                "member_ids": [self.bob.id],
            },
            format="json",
        )
        self.assertEqual(comp_res.status_code, status.HTTP_201_CREATED)
        comp_id = comp_res.data["id"]
        self.assertEqual(comp_res.data["skill_category"]["id"], self.skill.id)
        self.assertEqual(comp_res.data["members_count"], 1)
        self.assertEqual(comp_res.data["pending_invites_count"], 1)

        # Bob cannot read company messages before accepting invite
        self._auth(self.bob)
        blocked = self.client.get(reverse("messenger-channel-messages", args=[comp_id]))
        self.assertEqual(blocked.status_code, status.HTTP_403_FORBIDDEN)

        invites = self.client.get(reverse("messenger-invitation-list"))
        self.assertEqual(invites.status_code, status.HTTP_200_OK)
        self.assertEqual(invites.data["pending_count"], 1)
        inv_id = invites.data["results"][0]["id"]

        # Bob accepts strict virtual company invite and can then send messages inside it
        acc = self.client.post(
            reverse("messenger-invitation-respond", args=[inv_id]),
            {"decision": "approve"},
            format="json",
        )
        self.assertEqual(acc.status_code, status.HTTP_200_OK)
        self.assertEqual(acc.data["status"], "active")

        send_res = self.client.post(
            reverse("messenger-channel-messages", args=[comp_id]),
            {"body": "سلام همکاران شرکت مجازی!"},
            format="json",
        )
        self.assertEqual(send_res.status_code, status.HTTP_201_CREATED)
