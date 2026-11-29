from django.apps import AppConfig
from django.db.backends.signals import connection_created


def _configure_sqlite(sender, connection, **kwargs):
    if connection.vendor != "sqlite":
        return
    with connection.cursor() as cursor:
        cursor.execute("PRAGMA busy_timeout = 15000;")
        db_name = str(connection.settings_dict.get("NAME", ""))
        if db_name and db_name != ":memory:" and "mode=memory" not in db_name:
            cursor.execute("PRAGMA journal_mode = WAL;")
            cursor.execute("PRAGMA synchronous = NORMAL;")


class CommonConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.common"

    def ready(self) -> None:
        connection_created.connect(_configure_sqlite, dispatch_uid="pishkar_configure_sqlite")
