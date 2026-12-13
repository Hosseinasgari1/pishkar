from datetime import timedelta
import os
from pathlib import Path
import sys

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
PROJECT_ROOT = BASE_DIR.parent

for env_file in (PROJECT_ROOT / ".env", BASE_DIR / ".env"):
    if env_file.exists():
        load_dotenv(env_file)


def _env_bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: str = "") -> list[str]:
    raw = os.getenv(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


SECRET_KEY = os.getenv("SECRET_KEY", "dev-insecure-secret-key-change-in-production")

DEBUG = _env_bool("DEBUG", False)

ALLOWED_HOSTS = _env_list("ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "channels",
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    # Local apps
    "apps.common",
    "apps.accounts",
    "apps.profiles",
    "apps.jobs",
    "apps.chat",
    "apps.payments",
    "apps.develop",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"


def _postgres_database_config() -> dict:
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("POSTGRES_DB", "pishkar"),
        "USER": os.getenv("POSTGRES_USER", "pishkar"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", "pishkar_dev_password"),
        "HOST": os.getenv("POSTGRES_HOST", "postgres"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
    }


DATABASES = {
    "default": _postgres_database_config(),
}

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Tehran"
USE_I18N = True
USE_TZ = True

STATIC_URL = os.getenv("STATIC_URL", "/static/")
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = os.getenv("MEDIA_URL", "/media/")
MEDIA_ROOT = BASE_DIR / "media"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_THROTTLE_RATES": {
        "otp_phone": os.getenv("OTP_HOURLY_RATE", "10/hour"),
        "chat_message": os.getenv("CHAT_MESSAGE_RATE", "30/minute"),
        "payment_ops": os.getenv("PAYMENT_OPS_RATE", "60/minute"),
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=int(os.getenv("JWT_ACCESS_MINUTES", "15"))),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=int(os.getenv("JWT_REFRESH_DAYS", "7"))),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

JWT_REFRESH_COOKIE_NAME = os.getenv("JWT_REFRESH_COOKIE_NAME", "refresh_token")
JWT_REFRESH_COOKIE_PATH = os.getenv("JWT_REFRESH_COOKIE_PATH", "/api/auth/")
JWT_REFRESH_COOKIE_SAMESITE = os.getenv("JWT_REFRESH_COOKIE_SAMESITE", "Lax")
JWT_REFRESH_COOKIE_SECURE = _env_bool("JWT_REFRESH_COOKIE_SECURE", not DEBUG)

# SMS & OTP configuration
SMS_BACKEND = os.getenv("SMS_BACKEND", "console")
EXPOSE_TEST_OTP = _env_bool("EXPOSE_TEST_OTP", False)
OTP_TTL_SECONDS = int(os.getenv("OTP_TTL_SECONDS", "120"))
OTP_RESEND_COOLDOWN_SECONDS = int(os.getenv("OTP_RESEND_COOLDOWN_SECONDS", "60"))
OTP_MAX_ATTEMPTS = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
REGISTRATION_TOKEN_TTL_SECONDS = int(os.getenv("REGISTRATION_TOKEN_TTL_SECONDS", "900"))

# National Identity / Shahkar Verification configuration
NATIONAL_IDENTITY_BACKEND = os.getenv("NATIONAL_IDENTITY_BACKEND", "mock")
NATIONAL_IDENTITY_API_URL = os.getenv("NATIONAL_IDENTITY_API_URL", "").strip()
NATIONAL_IDENTITY_API_TOKEN = os.getenv("NATIONAL_IDENTITY_API_TOKEN", "").strip()
NATIONAL_IDENTITY_MOCK_FAIL_PHONES = _env_list("NATIONAL_IDENTITY_MOCK_FAIL_PHONES", "")

# Jobs & Matching configuration
JOB_INVITE_TTL_SECONDS = int(os.getenv("JOB_INVITE_TTL_SECONDS", "600"))
JOB_INVITE_BATCH_SIZE = int(os.getenv("JOB_INVITE_BATCH_SIZE", "3"))
JOB_MEDIA_STORAGE_BACKEND = os.getenv("JOB_MEDIA_STORAGE_BACKEND", "local")

# Chat & Channels configuration
REDIS_URL = os.getenv("REDIS_URL", "").strip()
_RUNNING_TESTS = len(sys.argv) > 1 and sys.argv[1] == "test"
if REDIS_URL and not _RUNNING_TESTS:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                "hosts": [REDIS_URL],
            },
        }
    }
else:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels.layers.InMemoryChannelLayer",
        }
    }

CHAT_MESSAGE_MAX_LENGTH = int(os.getenv("CHAT_MESSAGE_MAX_LENGTH", "2000"))
CHAT_MESSAGE_RATE_LIMIT = int(os.getenv("CHAT_MESSAGE_RATE_LIMIT", "30"))
CHAT_ATTACHMENT_URL_TTL = int(os.getenv("CHAT_ATTACHMENT_URL_TTL", "300"))
CHAT_ATTACHMENT_SIGNING_SALT = "pishkar-chat-attachment-v1"

# Payments & Escrow configuration (all monetary amounts are integers in TOMAN)
PLATFORM_FEE_PERCENT = int(os.getenv("PLATFORM_FEE_PERCENT", "0"))
PAYMENT_GATEWAY_BACKEND = os.getenv("PAYMENT_GATEWAY_BACKEND", "fake")
FAKE_GATEWAY_ENABLED = _env_bool(
    "FAKE_GATEWAY_ENABLED",
    DEBUG or _env_bool("EXPOSE_TEST_OTP", False),
)
DEPOSIT_CONFIRM_TIMEOUT_HOURS = int(os.getenv("DEPOSIT_CONFIRM_TIMEOUT_HOURS", "24"))
FINAL_RELEASE_AUTO_HOURS = int(os.getenv("FINAL_RELEASE_AUTO_HOURS", "72"))
MIN_WITHDRAW_AMOUNT = int(os.getenv("MIN_WITHDRAW_AMOUNT", "50000"))

CORS_ALLOW_CREDENTIALS = True
X_FRAME_OPTIONS = "SAMEORIGIN"
CORS_ALLOWED_ORIGINS = _env_list(
    "CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
CSRF_TRUSTED_ORIGINS = _env_list(
    "CSRF_TRUSTED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "standard": {
            "format": "[%(asctime)s] %(levelname)s %(name)s: %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "standard",
        },
    },
    "loggers": {
        "apps": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}

# /develop AI Studio & isolated preview configuration
DEVELOP_ENABLED = _env_bool("DEVELOP_ENABLED", True)
DEVELOP_REPO_DIR = Path(os.getenv("DEVELOP_REPO_DIR", str(PROJECT_ROOT)))
DEVELOP_PREVIEW_DIR = Path(
    os.getenv("DEVELOP_PREVIEW_DIR", str(PROJECT_ROOT.parent / f"{PROJECT_ROOT.name}-preview"))
)
DEVELOP_PREVIEW_BRANCH = os.getenv("DEVELOP_PREVIEW_BRANCH", "develop-preview")
DEVELOP_MAIN_BRANCH = os.getenv("DEVELOP_MAIN_BRANCH", "main")
DEVELOP_PREVIEW_PORT = int(os.getenv("DEVELOP_PREVIEW_PORT", "8001"))
DEVELOP_PREVIEW_PUBLIC_PATH = os.getenv("DEVELOP_PREVIEW_PUBLIC_PATH", "/preview/")
DEVELOP_PREVIEW_COOKIE_NAME = os.getenv("DEVELOP_PREVIEW_COOKIE_NAME", "pishkar_preview")
DEVELOP_PREVIEW_COOKIE_TTL = int(os.getenv("DEVELOP_PREVIEW_COOKIE_TTL", "43200"))
DEVELOP_AGY_BIN = os.getenv("DEVELOP_AGY_BIN", "").strip()
DEVELOP_AGY_MODEL = os.getenv("DEVELOP_AGY_MODEL", "").strip()
DEVELOP_AGY_PROXY = os.getenv("DEVELOP_AGY_PROXY", "").strip()
DEVELOP_AGY_HOME = os.getenv("DEVELOP_AGY_HOME", "").strip()
DEVELOP_AGY_TIMEOUT_SECONDS = int(os.getenv("DEVELOP_AGY_TIMEOUT_SECONDS", "600"))
DEVELOP_MAIN_SERVICE = os.getenv("DEVELOP_MAIN_SERVICE", "pishkar-backend")
DEVELOP_PREVIEW_SERVICE = os.getenv("DEVELOP_PREVIEW_SERVICE", "pishkar-preview")
DEVELOP_STATE_FILE = Path(
    os.getenv("DEVELOP_STATE_FILE", str(BASE_DIR / "data" / "develop_deploy_state.json"))
)
