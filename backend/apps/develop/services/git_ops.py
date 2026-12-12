import shutil
from pathlib import Path
from typing import Any

from django.conf import settings

from apps.develop.services.shell import run_command


def _git(cwd: Path, args: list[str], check: bool = True, timeout: int = 60) -> str:
    proc = run_command(["git", "-c", "safe.directory=*", *args], cwd=cwd, check=check, timeout=timeout)
    return proc.stdout


def classify_file_scope(path: str) -> str:
    normalized = path.replace("\\", "/").lstrip("./")
    if normalized.startswith("frontend/"):
        return "frontend"
    if normalized.startswith("backend/"):
        return "backend"
    return "other"


def get_commit_info(repo_dir: Path, ref: str = "HEAD") -> dict[str, str]:
    if not (repo_dir / ".git").exists():
        return {"sha": "", "short_sha": "", "subject": "", "branch": ""}
    sha = _git(repo_dir, ["rev-parse", ref], check=False).strip()
    short_sha = sha[:7] if sha else ""
    subject = _git(repo_dir, ["log", "-1", "--pretty=%s", ref], check=False).strip()
    branch = _git(repo_dir, ["rev-parse", "--abbrev-ref", ref], check=False).strip()
    return {
        "sha": sha,
        "short_sha": short_sha,
        "subject": subject,
        "branch": branch,
    }


def ensure_preview_worktree(
    repo_dir: Path | None = None,
    preview_dir: Path | None = None,
    preview_branch: str | None = None,
    main_branch: str | None = None,
) -> Path:
    """Ensure an isolated git worktree exists for the shared /preview environment."""
    repo = Path(repo_dir or settings.DEVELOP_REPO_DIR)
    preview = Path(preview_dir or settings.DEVELOP_PREVIEW_DIR)
    branch = preview_branch or settings.DEVELOP_PREVIEW_BRANCH
    base_branch = main_branch or settings.DEVELOP_MAIN_BRANCH

    if (preview / ".git").exists():
        return preview

    if preview.exists() and not any(preview.iterdir()):
        shutil.rmtree(preview, ignore_errors=True)

    preview.parent.mkdir(parents=True, exist_ok=True)
    _git(repo, ["worktree", "prune"], check=False)

    branch_exists = (
        run_command(
            ["git", "-c", "safe.directory=*", "show-ref", "--verify", f"refs/heads/{branch}"],
            cwd=repo,
            check=False,
        ).returncode
        == 0
    )

    if branch_exists:
        _git(repo, ["worktree", "add", str(preview), branch])
    else:
        _git(repo, ["worktree", "add", "-b", branch, str(preview), base_branch])

    return preview


def get_changed_files(preview_dir: Path, main_branch: str | None = None) -> list[dict[str, Any]]:
    """Return all tracked + untracked files in preview_dir that differ from main_branch."""
    if not (preview_dir / ".git").exists():
        return []
    base = main_branch or settings.DEVELOP_MAIN_BRANCH
    files_map: dict[str, str] = {}

    diff_out = _git(preview_dir, ["diff", "--name-status", base], check=False)
    for line in diff_out.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        status_code = parts[0].strip()[:1] or "M"
        path = parts[-1].strip().replace("\\", "/")
        if path:
            files_map[path] = status_code

    untracked_out = _git(preview_dir, ["ls-files", "--others", "--exclude-standard"], check=False)
    for line in untracked_out.splitlines():
        path = line.strip().replace("\\", "/")
        if path and path not in files_map:
            files_map[path] = "A"

    ignored = ("backend/.venv", "frontend/node_modules", "frontend/dist")
    return [
        {
            "path": path,
            "status": status_code,
            "scope": classify_file_scope(path),
        }
        for path, status_code in sorted(files_map.items())
        if not any(path == prefix or path.startswith(f"{prefix}/") for prefix in ignored)
    ]


def get_diff_summary(preview_dir: Path, main_branch: str | None = None, max_chars: int = 16000) -> dict[str, str]:
    """Return git diff --stat and truncated unified diff against main_branch."""
    if not (preview_dir / ".git").exists():
        return {"stat": "", "patch": ""}
    base = main_branch or settings.DEVELOP_MAIN_BRANCH
    stat = _git(preview_dir, ["diff", "--stat", base], check=False).strip()
    patch = _git(preview_dir, ["diff", base], check=False)
    if len(patch) > max_chars:
        patch = patch[:max_chars] + "\n... [diff truncated]"
    return {"stat": stat, "patch": patch}


def reset_preview_to_main(preview_dir: Path, main_branch: str | None = None) -> None:
    """Discard uncommitted and committed preview changes so preview matches main_branch."""
    base = main_branch or settings.DEVELOP_MAIN_BRANCH
    _git(preview_dir, ["reset", "--hard", base])
    _git(
        preview_dir,
        [
            "clean",
            "-fd",
            "-e",
            "backend/data",
            "-e",
            "backend/media",
            "-e",
            "backend/.venv",
            "-e",
            "backend/staticfiles",
            "-e",
            "frontend/node_modules",
            "-e",
            "frontend/dist",
            "-e",
            ".env",
        ],
    )
