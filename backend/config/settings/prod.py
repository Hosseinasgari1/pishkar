import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F401, F403
from .base import BASE_DIR, _env_bool, _env_list, _postgres_database_config

DEBUG = _env_bool("DEBUG", False)

if not os.getenv("SECRET_KEY"):
    raise ImproperlyConfigured("SECRET_KEY environment variable must be set in production.")

ALLOWED_HOSTS = _env_list("ALLOWED_HOSTS", "")
if not ALLOWED_HOSTS:
    raise ImproperlyConfigured("ALLOWED_HOSTS environment variable must be set in production.")
for _internal_host in ("localhost", "127.0.0.1"):
    if _internal_host not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(_internal_host)

_db_engine = os.getenv("DB_ENGINE", "postgres").strip().lower()
if _db_engine == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": Path(os.getenv("SQLITE_PATH", str(BASE_DIR / "db.sqlite3"))),
            "OPTIONS": {
                "timeout": 20,
            },
        }
    }
else:
    DATABASES = {
        "default": _postgres_database_config(),
    }

JWT_REFRESH_COOKIE_SECURE = _env_bool("JWT_REFRESH_COOKIE_SECURE", True)
SESSION_COOKIE_SECURE = _env_bool("SESSION_COOKIE_SECURE", JWT_REFRESH_COOKIE_SECURE)
CSRF_COOKIE_SECURE = _env_bool("CSRF_COOKIE_SECURE", JWT_REFRESH_COOKIE_SECURE)
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_SSL_REDIRECT = _env_bool("SECURE_SSL_REDIRECT", False)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = _env_bool("USE_X_FORWARDED_HOST", True)
SECURE_HSTS_SECONDS = int(os.getenv("SECURE_HSTS_SECONDS", "0"))
