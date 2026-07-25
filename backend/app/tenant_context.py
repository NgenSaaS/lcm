"""Request-scoped tenant context helpers (contextvars + DB SET LOCAL for RLS)."""
from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

_tenant_id_var: ContextVar[str | None] = ContextVar("tenant_id", default=None)
_tenant_slug_var: ContextVar[str | None] = ContextVar("tenant_slug", default=None)
_platform_mode_var: ContextVar[bool] = ContextVar("platform_mode", default=False)

DEFAULT_TENANT_ID = "t_default"
PLATFORM_TENANT_SENTINEL = "__platform__"


@dataclass(frozen=True, slots=True)
class TenantInfo:
    id: str
    slug: str
    name: str
    status: str


def get_current_tenant_id() -> str | None:
    return _tenant_id_var.get()


def get_current_tenant_slug() -> str | None:
    return _tenant_slug_var.get()


def is_platform_mode() -> bool:
    return _platform_mode_var.get()


def set_tenant_context(
    *,
    tenant_id: str | None = None,
    tenant_slug: str | None = None,
    platform: bool = False,
) -> None:
    _tenant_id_var.set(tenant_id)
    _tenant_slug_var.set(tenant_slug)
    _platform_mode_var.set(platform)


def clear_tenant_context() -> None:
    _tenant_id_var.set(None)
    _tenant_slug_var.set(None)
    _platform_mode_var.set(False)


def apply_rls_session(db: Session, tenant_id: str | None = None, *, platform: bool = False) -> None:
    """Set Postgres ``app.tenant_id`` for the current transaction (RLS)."""
    if platform:
        value = PLATFORM_TENANT_SENTINEL
    elif tenant_id:
        value = tenant_id
    else:
        value = get_current_tenant_id() or ""
    # SET LOCAL cannot use bind params for the setting name; value is escaped.
    safe = value.replace("'", "''")
    db.execute(text(f"SET LOCAL app.tenant_id = '{safe}'"))


def tenant_cache_prefix(tenant_id: str | None = None) -> str:
    tid = tenant_id or get_current_tenant_id() or "global"
    return f"crm:{tid}:"


def with_tenant_filter(query: Any, model: Any, tenant_id: str | None = None) -> Any:
    """Append ``Model.tenant_id == …`` to a SQLAlchemy select/query."""
    tid = tenant_id if tenant_id is not None else get_current_tenant_id()
    if not tid:
        return query
    return query.where(model.tenant_id == tid)
