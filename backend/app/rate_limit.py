"""Redis-backed rate limiting for auth and integration endpoints."""
from __future__ import annotations

from fastapi import HTTPException, Request, status
from redis.exceptions import RedisError

from app.redis_cache import get_redis


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "unknown"


def enforce_rate_limit(
    request: Request,
    *,
    scope: str,
    limit: int,
    window_seconds: int,
    subject: str | None = None,
) -> None:
    """Increment a fixed-window counter; raise 429 when over limit. Fail open if Redis is unavailable."""
    identity = subject or client_ip(request)
    key = f"rl:{scope}:{identity}"
    try:
        r = get_redis()
        count = int(r.incr(key))
        if count == 1:
            r.expire(key, window_seconds)
        if count > limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Try again later.",
            )
    except HTTPException:
        raise
    except RedisError:
        return
