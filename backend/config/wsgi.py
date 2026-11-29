import os
from pathlib import Path

from django.core.wsgi import get_wsgi_application

try:
    from dotenv import load_dotenv

    base_dir = Path(__file__).resolve().parent.parent
    for env_file in (base_dir.parent / ".env", base_dir / ".env"):
        if env_file.exists():
            load_dotenv(env_file)
except ImportError:
    pass

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

application = get_wsgi_application()
