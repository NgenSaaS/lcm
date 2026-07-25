"""Client portal login credentials — random one-time initial passwords."""
from __future__ import annotations

import secrets

PASSWORD_MAX_AGE_DAYS = 90


def portal_generate_initial_password() -> str:
    """Return a cryptographically random initial portal password (url-safe)."""
    # ~22 chars; high entropy; shown once to staff on client create / reset
    return secrets.token_urlsafe(16)


# Backwards-compatible alias used by older call sites / tests that expected a function.
# Email argument is ignored — passwords are no longer derived from email.
def portal_initial_password_plain(email: str = "") -> str:
    """Generate a new random initial password (email ignored; kept for call-site compat)."""
    _ = email
    return portal_generate_initial_password()
