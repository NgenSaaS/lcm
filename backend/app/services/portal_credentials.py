"""Client portal login credentials — initial password is MD5(hex) of normalized email."""
from __future__ import annotations

import hashlib

PASSWORD_MAX_AGE_DAYS = 90


def portal_initial_password_plain(email: str) -> str:
    """Return the initial portal password (MD5 hex digest of lowercased email)."""
    normalized = str(email or "").strip().lower()
    return hashlib.md5(normalized.encode("utf-8")).hexdigest()
