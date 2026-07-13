"""JWT jti revocation and refresh-token session store (Redis)."""
from __future__ import annotations

import uuid

from redis.exceptions import RedisError

from app.redis_cache import get_redis

REVOKED_PREFIX = "auth:revoked:"
REFRESH_PREFIX = "auth:refresh:"
EXCHANGE_PREFIX = "auth:oauth_exchange:"


def new_jti() -> str:
    return uuid.uuid4().hex


def revoke_jti(jti: str, ttl_seconds: int) -> None:
    if not jti or ttl_seconds <= 0:
        return
    try:
        get_redis().setex(f"{REVOKED_PREFIX}{jti}", ttl_seconds, "1")
    except RedisError:
        pass


def is_jti_revoked(jti: str | None) -> bool:
    if not jti:
        return False
    try:
        return bool(get_redis().exists(f"{REVOKED_PREFIX}{jti}"))
    except RedisError:
        return False


def store_refresh_session(jti: str, user_id: str, ttl_seconds: int) -> None:
    if not jti or not user_id:
        return
    try:
        get_redis().setex(f"{REFRESH_PREFIX}{jti}", ttl_seconds, user_id)
    except RedisError:
        pass


def get_refresh_user_id(jti: str) -> str | None:
    if not jti:
        return None
    try:
        val = get_redis().get(f"{REFRESH_PREFIX}{jti}")
        return str(val) if val else None
    except RedisError:
        return None


def revoke_refresh_session(jti: str) -> None:
    if not jti:
        return
    try:
        get_redis().delete(f"{REFRESH_PREFIX}{jti}")
    except RedisError:
        pass


def store_oauth_exchange(code: str, payload: dict, ttl_seconds: int = 120) -> None:
    import json

    try:
        get_redis().setex(f"{EXCHANGE_PREFIX}{code}", ttl_seconds, json.dumps(payload, default=str))
    except RedisError:
        pass


def pop_oauth_exchange(code: str) -> dict | None:
    import json

    if not code:
        return None
    key = f"{EXCHANGE_PREFIX}{code}"
    try:
        r = get_redis()
        raw = r.get(key)
        if raw:
            r.delete(key)
            return json.loads(raw)
    except (RedisError, json.JSONDecodeError):
        return None
    return None
