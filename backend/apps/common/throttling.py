from rest_framework.throttling import SimpleRateThrottle

from apps.common.utils import normalize_iranian_phone


class PhoneOTPRateThrottle(SimpleRateThrottle):
    """Hourly DRF rate limit keyed per normalized phone number."""

    scope = "otp_phone"

    def get_cache_key(self, request, view):
        raw_phone = request.data.get("phone") if hasattr(request, "data") else None
        if raw_phone:
            try:
                normalized = normalize_iranian_phone(str(raw_phone))
                ident = f"phone:{normalized}"
            except ValueError:
                ident = f"ip:{self.get_ident(request)}"
        else:
            ident = f"ip:{self.get_ident(request)}"

        return self.cache_format % {"scope": self.scope, "ident": ident}
