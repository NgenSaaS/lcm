"""Password change requirements for client portal users."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.models import User
from app.security import validate_password_strength
from app.services.portal_credentials import PASSWORD_MAX_AGE_DAYS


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
    """Return error message if invalid, else None. Uses global password strength policy."""
    pw = str(new_password or "")
    strength = validate_password_strength(pw)
    if not strength["valid"]:
        errs = strength["errors"]
        return errs[0] if isinstance(errs, list) and errs else str(errs)
    email_n = str(email or "").strip().lower()
    if email_n and pw.lower() == email_n:
        return "Password must not be the same as your email"
    local = email_n.split("@", 1)[0] if "@" in email_n else ""
    if local and len(local) >= 3 and pw.lower() == local:
        return "Password must not be the same as your email local-part"
    return None


def validate_staff_password(password: str) -> str | None:
    """Staff password set/reset — same strength policy as portal."""
    strength = validate_password_strength(str(password or ""))
    if not strength["valid"]:
        errs = strength["errors"]
        return errs[0] if isinstance(errs, list) and errs else str(errs)
    return None
