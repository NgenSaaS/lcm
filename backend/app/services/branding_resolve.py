"""Resolve branding fields for documents and API responses."""
from __future__ import annotations

from typing import Any


def resolve_document_logo_url(branding: dict[str, Any] | None) -> str | None:
    if not branding:
        return None
    doc = (branding.get("companyLogoUrl") or "").strip()
    if doc:
        return doc
    app = (branding.get("applicationLogoUrl") or "").strip()
    return app or None
