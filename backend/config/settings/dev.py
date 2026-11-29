import os

from .base import *  # noqa: F401, F403
from .base import BASE_DIR, _env_bool, _env_list, _postgres_database_config

DEBUG = _env_bool("DEBUG", True)

ALLOWED_HOSTS = _env_list("ALLOWED_HOSTS", "localhost,127.0.0.1,backend")

JWT_REFRESH_COOKIE_SECURE = _env_bool("JWT_REFRESH_COOKIE_SECURE", False)

# Use PostgreSQL when configured; allow SQLite locally when PostgreSQL is not available.
_db_engine = os.getenv(
    "DB_ENGINE",
    "postgres" if os.getenv("POSTGRES_HOST") else "sqlite",
).strip().lower()

if _db_engine == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
            "OPTIONS": {
                "timeout": 20,
            },
        }
    }
else:
    DATABASES = {
        "default": _postgres_database_config(),
    }
