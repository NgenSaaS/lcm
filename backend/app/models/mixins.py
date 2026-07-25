"""Shared ORM column helpers for multi-tenancy."""
from __future__ import annotations

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column


def _default_tenant_id(context) -> str | None:
    """Populate ``tenant_id`` on insert from the request-scoped tenant context.

    Falls back to :data:`DEFAULT_TENANT_ID` when no tenant is bound (seeds, background
    jobs, direct model creation) — mirroring the ``_tid()`` convention used across the
    CRUD layer. Platform operators (``is_platform_admin``) stay tenant-less (NULL).
    Explicit values always win since defaults only fire when the attribute is None.
    """
    from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

    tid = get_current_tenant_id()
    if tid:
        return tid
    try:
        params = context.get_current_parameters()
    except Exception:
        params = {}
    if params.get("is_platform_admin"):
        return None
    return DEFAULT_TENANT_ID


def TenantIdColumn(*, nullable: bool = False, ondelete: str = "CASCADE") -> Mapped[str]:
    """Denormalized ``tenant_id`` FK used for app filters and Postgres RLS.

    Auto-populated from :func:`app.tenant_context.get_current_tenant_id` so request
    handlers never have to set it manually; Postgres RLS (migration 018) enforces
    isolation as defense-in-depth.
    """
    return mapped_column(
        String(64),
        ForeignKey("tenants.id", ondelete=ondelete),
        nullable=nullable,
        index=True,
        default=_default_tenant_id,
    )
