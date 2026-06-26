"""Role helpers for settings and super-user assignment."""
from __future__ import annotations

from app.models import User


def user_can_access_settings(user: User) -> bool:
    return user.role == "boss" or (user.role == "admin" and bool(user.is_super_user))


def user_can_edit_settings(user: User) -> bool:
    """Super admin only — boss may view settings but not change global configuration."""
    return user.role == "admin" and bool(user.is_super_user)


def user_can_bulk_import(user: User) -> bool:
    """Bulk Excel import — super admin only."""
    return user_can_edit_settings(user)


def user_can_assign_super_user(actor: User) -> bool:
    return user_can_edit_settings(actor)
