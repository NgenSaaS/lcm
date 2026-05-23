"""Redis cache for /api/app/shell — reduces repeated settings/user/template reads."""
from __future__ import annotations

from typing import Any

from app.config import get_settings
from app.redis_cache import cache_delete, cache_get, cache_set

SHELL_CACHE_KEY = "crm:app_shell:v1"


def get_cached_shell() -> dict[str, Any] | None:
    hit = cache_get(SHELL_CACHE_KEY)
    return hit if isinstance(hit, dict) else None


def set_cached_shell(payload: dict[str, Any]) -> None:
    ttl = get_settings().shell_cache_ttl_seconds
    cache_set(SHELL_CACHE_KEY, payload, ttl=ttl)


def invalidate_app_shell_cache() -> None:
    cache_delete(SHELL_CACHE_KEY)
