"""JWT denylist (logout / revocation) backed by Redis."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from app.config import get_settings
from app.redis_cache import get_redis

_log = logging.getLogger(__name__)
_PREFIX = "auth:deny:jti:"


def _alert_redis_failure(op: str, exc: BaseException) -> None:
    _log.error("JWT denylist Redis failure op=%s: %s", op, exc, exc_info=True)
    dsn = (get_settings().sentry_dsn or "").strip()
    if dsn:
        try:
            import sentry_sdk

            sentry_sdk.capture_exception(exc)
        except Exception:
            _log.warning("Failed to report denylist error to Sentry", exc_info=True)


def deny_jti(jti: str, exp: datetime | int | float | None) -> None:
    """Mark a JWT id as revoked until its natural expiry."""
    if not jti:
        return
    try:
        ttl = 3600
        if exp is not None:
            if isinstance(exp, datetime):
                ts = exp.timestamp()
            else:
                ts = float(exp)
            ttl = max(1, int(ts - datetime.now(timezone.utc).timestamp()))
        get_redis().setex(f"{_PREFIX}{jti}", ttl, "1")
    except Exception as e:
        _alert_redis_failure("deny_jti", e)


def is_jti_denied(jti: str | None) -> bool:
    """Return True if jti is revoked.

    On Redis errors: fail-closed (deny) when ``AUTH_DENYLIST_FAIL_CLOSED=true``
    or ``ENVIRONMENT=production``; otherwise fail-open (allow) for local/dev.
    """
    if not jti:
        return False
    try:
        return bool(get_redis().get(f"{_PREFIX}{jti}"))
    except Exception as e:
        _alert_redis_failure("is_jti_denied", e)
        settings = get_settings()
        fail_closed = bool(settings.auth_denylist_fail_closed) or (
            (settings.environment or "").lower() == "production"
        )
        if fail_closed:
            _log.error("Denylist Redis down — failing closed (denying token)")
            return True
        return False
