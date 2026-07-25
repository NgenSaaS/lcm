"""JWT denylist (logout / revocation) backed by Redis."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from app.redis_cache import get_redis

_log = logging.getLogger(__name__)
_PREFIX = "auth:deny:jti:"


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
    except Exception:
        _log.warning("Failed to denylist jti", exc_info=True)


def is_jti_denied(jti: str | None) -> bool:
    if not jti:
        return False
    try:
        return bool(get_redis().get(f"{_PREFIX}{jti}"))
    except Exception:
        return False
