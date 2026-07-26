"""Primary platform-admin helpers (first-tenant master operator)."""
from __future__ import annotations

from app.config import get_settings
from app.models import User


def primary_platform_admin_id() -> str:
    return (get_settings().first_super_admin_user_id or "u_admin").strip() or "u_admin"


def is_primary_platform_admin(user: User | None) -> bool:
    if not user or not getattr(user, "is_platform_admin", False):
        return False
    return str(user.id) == primary_platform_admin_id()
