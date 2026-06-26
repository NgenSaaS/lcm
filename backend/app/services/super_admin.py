"""Super admin helpers — password reset and primary account identity."""
from __future__ import annotations

from app.config import get_settings
from app.models import User
from app.services.user_access import user_can_edit_settings


def user_is_first_super_admin(user: User) -> bool:
    """True only for the configured primary super admin (default seeded ``u_admin``)."""
    if user.role != "admin" or not bool(user.is_super_user):
        return False
    return user.id == get_settings().first_super_admin_user_id


def user_can_reset_any_password(actor: User) -> bool:
    """Any super admin may reset staff and client portal passwords."""
    return user_can_edit_settings(actor)
