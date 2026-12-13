import io
import json
import subprocess
import tempfile
from pathlib import Path
from unittest.mock import patch

from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.develop.models import DevelopMessage, DevelopWorkspace
from apps.develop.services import agy_runner, git_ops, preview_cookie
from config.asgi import application

User = get_user_model()


class DevelopPermissionsAndApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.normal_user = User.objects.create_user(
            username="1111111111",
            phone="09120000001",
            password="StrongPassword123!",
            is_phone_verified=True,
        )
        self.staff_user = User.objects.create_superuser(
            username="2222222222",
            phone="09120000002",
            password="StrongPassword123!",
        )

    def test_requires_authentication(self):
        res = self.client.get("/api/develop/status/")
        self.assertEqual(res.status_code, 401)

    def test_rejects_non_staff_user(self):
        self.client.force_authenticate(user=self.normal_user)
        for path in ("/api/develop/status/", "/api/develop/messages/"):
            res = self.client.get(path)
            self.assertEqual(res.status_code, 403)
        res = self.client.post("/api/develop/prompt/", {"prompt": "test"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_me_endpoint_exposes_is_staff_flags(self):
        self.client.force_authenticate(user=self.staff_user)
        res = self.client.get("/api/me/")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["is_staff"])
        self.assertTrue(res.data["is_superuser"])

    @patch("apps.develop.views.find_agy_binary", return_value="agy")
    @patch("apps.develop.views.check_preview_health", return_value=True)
    @patch("apps.develop.views.get_commit_info", return_value={"sha": "abc1234567", "short_sha": "abc1234", "subject": "init", "branch": "main"})
    @patch("apps.develop.views.get_diff_summary", return_value={"stat": "", "patch": ""})
    @patch("apps.develop.views.get_changed_files", return_value=[])
    @patch("apps.develop.views.ensure_preview_worktree", return_value=Path("/tmp/preview"))
    def test_staff_status_endpoint(self, *_mocks):
        self.client.force_authenticate(user=self.staff_user)
        res = self.client.get("/api/develop/status/")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["agy_available"])
        self.assertTrue(res.data["preview_healthy"])
        self.assertEqual(res.data["preview_url"], "/preview/")

    def test_prompt_worker_parses_agy_stream_json_and_builds_preview(self):
        workspace, _ = DevelopWorkspace.objects.get_or_create(slug="shared")
        user_msg = DevelopMessage.objects.create(
            workspace=workspace,
            author=self.staff_user,
            role=DevelopMessage.Role.USER,
            content="رنگ دکمه را سبز کن",
        )
        assistant_msg = DevelopMessage.objects.create(
            workspace=workspace,
            role=DevelopMessage.Role.ASSISTANT,
            status=DevelopMessage.Status.STREAMING,
        )

        ndjson = "\n".join(
            [
                json.dumps({"event": "init", "conversation_id": "conv-xyz-123", "init": {"cwd": "/tmp/preview"}}),
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {
                            "step_index": 1,
                            "state": "DONE",
                            "step_type": "code_action",
                            "summary": "Edited frontend/src/index.css",
                        },
                    }
                ),
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {
                            "step_index": 2,
                            "state": "ACTIVE",
                            "step_type": "agent_response",
                            "text_delta": "تغییرات اعمال شد.",
                        },
                    }
                ),
                json.dumps(
                    {
                        "event": "result",
                        "result": {
                            "conversation_id": "conv-xyz-123",
                            "status": "SUCCESS",
                            "response": "تغییرات اعمال شد.",
                        },
                    }
                ),
            ]
        )

        class FakeProc:
            pid = 99999
            stdout = io.StringIO(ndjson + "\n")

            def wait(self):
                return 0

        with (
            patch("apps.develop.services.agy_runner.ensure_preview_worktree", return_value=Path("/tmp/preview")),
            patch("apps.develop.services.agy_runner.find_agy_binary", return_value="agy"),
            patch("apps.develop.services.agy_runner.subprocess.Popen", return_value=FakeProc()),
            patch(
                "apps.develop.services.agy_runner.rebuild_and_restart_preview",
                return_value={"preview_url": "/preview/", "healthy": True, "changed_files": []},
            ),
            patch(
                "apps.develop.services.agy_runner.get_changed_files",
                return_value=[{"path": "frontend/src/index.css", "status": "M", "scope": "frontend"}],
            ),
        ):
            agy_runner._run_prompt_worker(workspace.id, user_msg.id, assistant_msg.id, "رنگ دکمه را سبز کن")

        workspace.refresh_from_db()
        assistant_msg.refresh_from_db()
        self.assertEqual(workspace.agy_conversation_id, "conv-xyz-123")
        self.assertEqual(workspace.status, DevelopWorkspace.Status.IDLE)
        self.assertTrue(workspace.preview_healthy)
        self.assertEqual(assistant_msg.status, DevelopMessage.Status.DONE)
        self.assertIn("تغییرات اعمال شد.", assistant_msg.content)
        self.assertEqual(assistant_msg.preview_url, "/preview/")
        self.assertEqual(len(assistant_msg.changed_files), 1)
        self.assertTrue(any(s["id"] == "preview-build" and s["state"] == "done" for s in assistant_msg.steps))

    def test_preview_cookie_session_enter_check_and_exit(self):
        # Without cookie -> 401
        res = self.client.get("/api/develop/preview-check/")
        self.assertEqual(res.status_code, 401)

        # Tampered cookie -> 401
        self.client.cookies["pishkar_preview"] = "1.9999999999.forged"
        res = self.client.get("/api/develop/preview-check/")
        self.assertEqual(res.status_code, 401)

        # Authenticated staff creates preview session
        self.client.force_authenticate(user=self.staff_user)
        with patch("apps.develop.views.check_preview_health", return_value=True):
            sess = self.client.post("/api/develop/preview-session/", {"to": "/login"}, format="json")
        self.assertEqual(sess.status_code, 200)
        self.assertIn("pishkar_preview", sess.cookies)
        self.assertIn("ticket=", sess.data["preview_url"])

        # Nginx auth_request check with valid cookie -> 200
        self.client.force_authenticate(user=None)
        self.client.cookies["pishkar_preview"] = sess.cookies["pishkar_preview"].value
        check_ok = self.client.get("/api/develop/preview-check/")
        self.assertEqual(check_ok.status_code, 200)
        self.assertTrue(check_ok.data["ok"])

        # Open ticket URL redirects safely under /preview/
        ticket = preview_cookie.make_preview_ticket(self.staff_user.id)
        enter_res = self.client.get(f"/api/develop/preview/?ticket={ticket}&to=/rooms")
        self.assertEqual(enter_res.status_code, 302)
        self.assertEqual(enter_res["Location"], "/preview/rooms")

        # Unsafe targets fall back to /preview/
        self.assertEqual(preview_cookie.sanitize_preview_target("//evil.com"), "/preview/")
        self.assertEqual(preview_cookie.sanitize_preview_target("/develop"), "/preview/")
        self.assertEqual(preview_cookie.sanitize_preview_target("/preview/login"), "/preview/login")

        # Exit clears cookie
        exit_res = self.client.get("/api/develop/preview-exit/?to=/develop")
        self.assertEqual(exit_res.status_code, 302)
        self.assertEqual(exit_res["Location"], "/develop")
        self.assertEqual(exit_res.cookies["pishkar_preview"].value, "")

    @override_settings(DEVELOP_AGY_PROXY="http://127.0.0.1:12082")
    def test_models_endpoint_uses_proxy_and_parses_agy_models(self):
        self.client.force_authenticate(user=self.staff_user)

        class FakeCompleted:
            returncode = 0
            stdout = "Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\n"
            stderr = ""

        with (
            patch("apps.develop.services.agy_runner.find_agy_binary", return_value="/usr/local/bin/agy"),
            patch("apps.develop.services.agy_runner.subprocess.run", return_value=FakeCompleted()) as mock_run,
        ):
            res = self.client.get("/api/develop/models/")

        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["signed_in"])
        self.assertEqual(len(res.data["models"]), 2)
        self.assertEqual(res.data["models"][0]["id"], "gemini-4-hydrogen-high")
        passed_env = mock_run.call_args.kwargs["env"]
        self.assertEqual(passed_env["HTTPS_PROXY"], "http://127.0.0.1:12082")

    def test_deploy_requires_changes(self):
        self.client.force_authenticate(user=self.staff_user)
        with (
            patch("apps.develop.services.deploy_manager.ensure_preview_worktree", return_value=Path("/tmp/preview")),
            patch("apps.develop.services.deploy_manager.get_changed_files", return_value=[]),
        ):
            res = self.client.post("/api/develop/deploy/")
        self.assertEqual(res.status_code, 400)


class DevelopGitWorktreeTests(TestCase):
    def test_worktree_changed_files_and_reset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo = root / "repo"
            preview = root / "preview"
            repo.mkdir()

            def run_git(cwd: Path, *args: str):
                subprocess.run(
                    ["git", *args],
                    cwd=cwd,
                    check=True,
                    capture_output=True,
                    text=True,
                )

            run_git(repo, "init", "-b", "main")
            run_git(repo, "config", "user.name", "Test")
            run_git(repo, "config", "user.email", "test@example.com")
            (repo / "frontend").mkdir()
            (repo / "frontend" / "app.txt").write_text("v1", encoding="utf-8")
            run_git(repo, "add", ".")
            run_git(repo, "commit", "-m", "initial")

            with override_settings(
                DEVELOP_REPO_DIR=repo,
                DEVELOP_PREVIEW_DIR=preview,
                DEVELOP_PREVIEW_BRANCH="develop-preview",
                DEVELOP_MAIN_BRANCH="main",
            ):
                created = git_ops.ensure_preview_worktree()
                self.assertEqual(created, preview)
                (preview / "frontend" / "app.txt").write_text("v2", encoding="utf-8")
                (preview / "frontend" / "new.txt").write_text("new", encoding="utf-8")

                changed = git_ops.get_changed_files(preview, main_branch="main")
                paths = {item["path"]: item for item in changed}
                self.assertIn("frontend/app.txt", paths)
                self.assertEqual(paths["frontend/app.txt"]["status"], "M")
                self.assertIn("frontend/new.txt", paths)
                self.assertEqual(paths["frontend/new.txt"]["status"], "A")

                git_ops.reset_preview_to_main(preview, main_branch="main")
                self.assertEqual(git_ops.get_changed_files(preview, main_branch="main"), [])


class DevelopWebsocketTests(TransactionTestCase):
    def setUp(self):
        self.normal = User.objects.create_user(
            username="3333333333",
            phone="09120000003",
            password="StrongPassword123!",
            is_phone_verified=True,
        )
        self.staff = User.objects.create_superuser(
            username="4444444444",
            phone="09120000004",
            password="StrongPassword123!",
        )

    def test_websocket_staff_only(self):
        normal_token = str(AccessToken.for_user(self.normal))
        staff_token = str(AccessToken.for_user(self.staff))

        async def run():
            comm_normal = WebsocketCommunicator(application, f"/ws/develop/?token={normal_token}")
            connected, _ = await comm_normal.connect()
            self.assertFalse(connected)

            comm_staff = WebsocketCommunicator(application, f"/ws/develop/?token={staff_token}")
            connected_staff, close_code = await comm_staff.connect()
            self.assertTrue(connected_staff, f"Expected WS accept, got close_code={close_code}")
            await comm_staff.disconnect()

        async_to_sync(run)()
