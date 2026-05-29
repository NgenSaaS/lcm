"""Role helpers for settings and super-user assignment."""
from __future__ import annotations

from app.models import User


def user_can_access_settings(user: User) -> bool:
    return user.role == "boss" or (user.role == "admin" and bool(user.is_super_user))


def user_can_assign_super_user(actor: User) -> bool:
    return actor.role == "boss" or (actor.role == "admin" and bool(actor.is_super_user))
