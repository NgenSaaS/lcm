"""Generate new primary-key strings for document rows (UUID4 hex, URL-safe)."""
from __future__ import annotations

import uuid


def new_id() -> str:
    return str(uuid.uuid4())
