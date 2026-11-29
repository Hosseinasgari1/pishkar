from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files.storage import FileSystemStorage, Storage
from django.utils.deconstruct import deconstructible
from django.utils.module_loading import import_string


@deconstructible
class LocalJobMediaStorage(FileSystemStorage):
    """Local MEDIA_ROOT storage backend; swap via JOB_MEDIA_STORAGE_BACKEND for S3/MinIO."""


def get_media_storage() -> Storage:
    """Resolve configured storage backend for JobMedia files."""
    configured = getattr(settings, "JOB_MEDIA_STORAGE_BACKEND", "local").strip()
    if configured.lower() == "local":
        return LocalJobMediaStorage()

    try:
        storage_cls = import_string(configured)
    except ImportError as exc:
        raise ImproperlyConfigured(f"Could not import media storage '{configured}'.") from exc

    if not issubclass(storage_cls, Storage):
        raise ImproperlyConfigured(f"Media storage '{configured}' must subclass Storage.")
    return storage_cls()
