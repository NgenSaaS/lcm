"""Redis cache for authenticated user rows — avoids per-request SELECT on hot paths."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import User
from app.redis_cache import cache_delete, cache_get, cache_set

_PREFIX = "crm:user:auth:"


def _cache_key(user_id: str) -> str:
    return f"{_PREFIX}{user_id}"


def _ttl() -> int:
    return get_settings().user_auth_cache_ttl_seconds


def _serialize(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "tenant_id": user.tenant_id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "is_super_user": bool(user.is_super_user),
        "is_platform_admin": bool(getattr(user, "is_platform_admin", False)),
        "avatar_url": user.avatar_url,
        "must_change_password": bool(user.must_change_password),
        "password_changed_at": (
            user.password_changed_at.astimezone().isoformat()
            if user.password_changed_at is not None
            else None
        ),
        "client_id": user.client_id,
        "created_at": (
            user.created_at.astimezone().isoformat() if user.created_at is not None else None
        ),
    }


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value)


def _deserialize(data: dict[str, Any]) -> User:
    return User(
        id=str(data["id"]),
        tenant_id=data.get("tenant_id"),
        email=str(data["email"]),
        name=str(data.get("name") or ""),
        role=str(data["role"]),
        is_super_user=bool(data.get("is_super_user")),
        is_platform_admin=bool(data.get("is_platform_admin")),
        avatar_url=data.get("avatar_url"),
        must_change_password=bool(data.get("must_change_password")),
        password_changed_at=_parse_dt(data.get("password_changed_at")),
        client_id=data.get("client_id"),
        created_at=_parse_dt(data.get("created_at")),
    )


def set_user_auth_cache(user: User) -> None:
    cache_set(_cache_key(user.id), _serialize(user), ttl=_ttl())


def invalidate_user_auth_cache(user_id: str | None = None) -> None:
    if user_id:
        cache_delete(_cache_key(user_id))


def load_authenticated_user(db: Session, user_id: str) -> User | None:
    """Return user from Redis cache (detached) or DB (session-bound); cache on DB hit."""
    hit = cache_get(_cache_key(user_id))
    if isinstance(hit, dict) and hit.get("id"):
        # Detached instance is enough for auth deps (role/id checks); mutating routes reload via db.get.
        return _deserialize(hit)

    user = db.get(User, user_id)
    if user is not None:
        set_user_auth_cache(user)
    return user
