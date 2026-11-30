from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

User = get_user_model()


@database_sync_to_async
def authenticate_access_token(raw_token: str):
    if not raw_token:
        return AnonymousUser()
    try:
        token = AccessToken(raw_token)
        user_id = token.get("user_id")
        if not user_id:
            return AnonymousUser()
        user = User.objects.select_related("profile").filter(
            pk=user_id,
            is_active=True,
            is_phone_verified=True,
        ).first()
        return user if user is not None else AnonymousUser()
    except (TokenError, ValueError, TypeError):
        return AnonymousUser()


class JWTAuthMiddleware:
    """Authenticate WebSocket connections via ?token=<jwt> without logging tokens."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        raw_qs = scope.get("query_string", b"").decode("utf-8", errors="ignore")
        params = parse_qs(raw_qs)
        token_list = params.get("token")
        raw_token = token_list[0].strip() if token_list else ""

        scope["has_query_token"] = bool(raw_token)
        if raw_token:
            scope["user"] = await authenticate_access_token(raw_token)
        else:
            scope["user"] = AnonymousUser()

        return await self.inner(scope, receive, send)
