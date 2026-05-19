"""Password change requirements for client portal users."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.models import User
from app.services.portal_credentials import PASSWORD_MAX_AGE_DAYS, portal_initial_password_plain

MIN_NEW_PASSWORD_LEN = 8


def portal_password_change_required(user: User) -> bool:
    if user.role != "client_portal":
        return False
    if user.must_change_password:
        return True
    if user.password_changed_at is None:
        return True
    changed = user.password_changed_at
    if changed.tzinfo is None:
        changed = changed.replace(tzinfo=timezone.utc)
    expiry = changed + timedelta(days=PASSWORD_MAX_AGE_DAYS)
    return datetime.now(timezone.utc) >= expiry


def validate_new_portal_password(email: str, new_password: str) -> str | None:
    """Return error message if invalid, else None."""
    pw = str(new_password or "")
    if len(pw) < MIN_NEW_PASSWORD_LEN:
        return f"Password must be at least {MIN_NEW_PASSWORD_LEN} characters"
    initial = portal_initial_password_plain(email)
    if pw == initial:
        return "Choose a password different from your initial temporary password"
    return None
