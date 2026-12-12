import os
from pathlib import Path

from django.core.asgi import get_asgi_application

try:
    from dotenv import load_dotenv

    base_dir = Path(__file__).resolve().parent.parent
    for env_file in (base_dir.parent / ".env", base_dir / ".env"):
        if env_file.exists():
            load_dotenv(env_file)
except ImportError:
    pass

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from apps.chat.middleware import JWTAuthMiddleware  # noqa: E402
from apps.chat.routing import websocket_urlpatterns as chat_ws_urlpatterns  # noqa: E402
from apps.develop.routing import websocket_urlpatterns as develop_ws_urlpatterns  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        "websocket": JWTAuthMiddleware(URLRouter(chat_ws_urlpatterns + develop_ws_urlpatterns)),
    }
)
