import os
import shutil
import subprocess
from pathlib import Path


def resolve_python_bin(backend_dir: Path, fallback_dir: Path | None = None) -> str:
    """Locate the virtualenv Python executable for a backend directory."""
    candidates = [
        backend_dir / ".venv" / "bin" / "python",
        backend_dir / ".venv" / "Scripts" / "python.exe",
    ]
    if fallback_dir is not None:
        candidates.extend(
            [
                fallback_dir / ".venv" / "bin" / "python",
                fallback_dir / ".venv" / "Scripts" / "python.exe",
            ]
        )
    for candidate in candidates:
        if candidate.exists():
            return str(candidate)
    return shutil.which("python3") or shutil.which("python") or "python"


def resolve_daphne_bin(backend_dir: Path, fallback_dir: Path | None = None) -> str | None:
    """Locate the daphne executable inside the virtualenv or PATH."""
    candidates = [
        backend_dir / ".venv" / "bin" / "daphne",
        backend_dir / ".venv" / "Scripts" / "daphne.exe",
    ]
    if fallback_dir is not None:
        candidates.extend(
            [
                fallback_dir / ".venv" / "bin" / "daphne",
                fallback_dir / ".venv" / "Scripts" / "daphne.exe",
            ]
        )
    for candidate in candidates:
        if candidate.exists():
            return str(candidate)
    return shutil.which("daphne")


def resolve_npm_bin() -> str:
    """Locate npm executable across Linux, WSL, and Windows."""
    return shutil.which("npm") or shutil.which("npm.cmd") or "npm"


def run_command(
    cmd: list[str],
    cwd: Path,
    env: dict[str, str] | None = None,
    timeout: int = 300,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    """Run a subprocess synchronously with UTF-8 output capture."""
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=merged_env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        check=False,
    )
    if check and proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Command {' '.join(cmd)} failed ({proc.returncode}): {detail}")
    return proc
