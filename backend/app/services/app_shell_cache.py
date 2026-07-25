"""Redis cache for /api/app/shell — reduces repeated settings/user/template reads."""
from __future__ import annotations

from typing import Any

from app.config import get_settings
from app.redis_cache import cache_delete, cache_get, cache_set
from app.tenant_context import get_current_tenant_id, tenant_cache_prefix


def _shell_key(tenant_id: str | None = None) -> str:
    return f"{tenant_cache_prefix(tenant_id)}app_shell:v1"


def get_cached_shell(tenant_id: str | None = None) -> dict[str, Any] | None:
    hit = cache_get(_shell_key(tenant_id))
    return hit if isinstance(hit, dict) else None


def set_cached_shell(payload: dict[str, Any], tenant_id: str | None = None) -> None:
    ttl = get_settings().shell_cache_ttl_seconds
    cache_set(_shell_key(tenant_id), payload, ttl=ttl)


def invalidate_app_shell_cache(tenant_id: str | None = None) -> None:
    cache_delete(_shell_key(tenant_id or get_current_tenant_id()))
