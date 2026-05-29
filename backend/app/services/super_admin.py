"""Canonical first super admin — sole account allowed to reset any user's password."""
from __future__ import annotations

from app.config import get_settings
from app.models import User


def user_is_first_super_admin(user: User) -> bool:
    """True only for the configured primary super admin (default seeded ``u_admin``)."""
    if user.role != "admin" or not bool(user.is_super_user):
        return False
    return user.id == get_settings().first_super_admin_user_id


def user_can_reset_any_password(actor: User) -> bool:
    return user_is_first_super_admin(actor)
