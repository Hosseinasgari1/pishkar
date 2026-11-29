#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
from pathlib import Path
import sys


def _preload_dotenv() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    base_dir = Path(__file__).resolve().parent
    for env_file in (base_dir.parent / ".env", base_dir / ".env"):
        if env_file.exists():
            load_dotenv(env_file)


def main():
    """Run administrative tasks."""
    _preload_dotenv()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Are you sure it's installed and "
            "available on your PYTHONPATH environment variable? Did you "
            "forget to activate a virtual environment?"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
