"""Client portal login credentials — cryptographically random initial passwords."""
from __future__ import annotations

import secrets
import string

PASSWORD_MAX_AGE_DAYS = 90

# URL-safe chars minus ambiguous symbols for one-time handoff to clients.
_PORTAL_PASSWORD_ALPHABET = string.ascii_letters + string.digits


def generate_portal_initial_password() -> str:
    """Return a random initial portal password (16 chars). Shown once when a client is created."""
    return "".join(secrets.choice(_PORTAL_PASSWORD_ALPHABET) for _ in range(16))
