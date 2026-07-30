"""Per-tenant CRM module catalog, cascade resolution, and enforcement."""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.tenant_module import TenantModule
from app.redis_cache import cache_delete, cache_get, cache_set
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 60


@dataclass(frozen=True)
class ModuleDef:
    code: str
    label: str
    depends_on: tuple[str, ...] = ()
    always_on: bool = False
    description: str = ""


# Toggleable CRM modules + always-on shell (shell codes are never stored as disabled).
MODULE_CATALOG: tuple[ModuleDef, ...] = (
    ModuleDef("dashboard", "Dashboard", always_on=True, description="Workspace home"),
    ModuleDef("users", "Users", always_on=True, description="Staff user management"),
    ModuleDef("settings", "Settings", always_on=True, description="Workspace settings"),
    ModuleDef("help", "Help", always_on=True, description="Help center"),
    ModuleDef("platform", "Platform", always_on=True, description="Platform control plane"),
    ModuleDef("clients", "Clients", description="Client master data"),
    ModuleDef("enquiries", "Enquiries", depends_on=("clients",), description="Enquiries and pricing"),
    ModuleDef(
        "quotations",
        "Quotations",
        depends_on=("enquiries",),
        description="Sales quotations",
    ),
    ModuleDef(
        "invoices",
        "Invoices",
        depends_on=("quotations",),
        description="Invoices and payment status",
    ),
    ModuleDef(
        "shipments",
        "Shipments",
        depends_on=("invoices",),
        description="Shipment tracking",
    ),
    ModuleDef(
        "carrier_intel",
        "Carrier intel",
        depends_on=("shipments",),
        description="Multi-provider rates assist + ocean/air visibility (SeaRates, Vizion, AIS, CargoAi)",
    ),
    ModuleDef(
        "client_portal",
        "Client Portal",
        depends_on=("clients",),
        description="Client self-service portal",
    ),
    ModuleDef("reports", "Reports", description="Analytics reports"),
    ModuleDef("bulk_import", "Bulk Import", description="CSV / spreadsheet import"),
    ModuleDef("email_templates", "Email Templates", description="Outbound email templates"),
    ModuleDef(
        "customs_partner",
        "Customs (partner)",
        depends_on=("enquiries",),
        description="Partner-led ICEGATE/CHA customs jobs — references and handoff, not native filing",
    ),
    ModuleDef(
        "compliance_toolkit",
        "Compliance toolkit",
        depends_on=("enquiries",),
        description="GSTIN/IEC validators, HS helper, doc readiness, DG prompts, compliance pack PDF",
    ),
    ModuleDef(
        "accounting_sync",
        "Accounting sync",
        depends_on=("invoices",),
        description="Push invoices/payments to QuickBooks, Zoho Books, or TallyPrime (outbox + adapters)",
    ),
)

_BY_CODE: dict[str, ModuleDef] = {m.code: m for m in MODULE_CATALOG}
TOGGLEABLE_CODES: tuple[str, ...] = tuple(m.code for m in MODULE_CATALOG if not m.always_on)
ALWAYS_ON_CODES: frozenset[str] = frozenset(m.code for m in MODULE_CATALOG if m.always_on)
ALL_CODES: frozenset[str] = frozenset(_BY_CODE)


def _cache_key(tenant_id: str) -> str:
    return f"crm:tenant:modules:{tenant_id}"


def bust_modules_cache(tenant_id: str) -> None:
    try:
        cache_delete(_cache_key(tenant_id))
    except Exception:
        _log.debug("modules cache bust failed tenant=%s", tenant_id, exc_info=True)


def direct_dependents(code: str) -> list[str]:
    return [m.code for m in MODULE_CATALOG if code in m.depends_on]


def transitive_dependents(code: str) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    stack = list(direct_dependents(code))
    while stack:
        cur = stack.pop()
        if cur in seen:
            continue
        seen.add(cur)
        out.append(cur)
        stack.extend(direct_dependents(cur))
    return out


def transitive_prerequisites(code: str) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    stack = list(_BY_CODE[code].depends_on) if code in _BY_CODE else []
    while stack:
        cur = stack.pop()
        if cur in seen or cur not in _BY_CODE:
            continue
        seen.add(cur)
        out.append(cur)
        stack.extend(_BY_CODE[cur].depends_on)
    return out


def catalog_payload() -> dict[str, Any]:
    modules = [
        {
            "code": m.code,
            "label": m.label,
            "dependsOn": list(m.depends_on),
            "alwaysOn": m.always_on,
            "description": m.description,
            "dependents": direct_dependents(m.code),
        }
        for m in MODULE_CATALOG
    ]
    return {"modules": modules, "toggleable": list(TOGGLEABLE_CODES)}


def default_modules_map(*, enabled: bool = True) -> dict[str, bool]:
    return {code: enabled for code in TOGGLEABLE_CODES}


def resolve_effective(
    desired: dict[str, bool],
    *,
    explicit: dict[str, bool] | None = None,
) -> dict[str, bool]:
    """Resolve module flags with cascade rules.

    ``desired`` is the full target map (defaults + overlays).
    ``explicit`` (if provided) is the user-intent subset that drives cascade
    expansion — so merging with an existing all-true map does not treat every
    unchanged ``True`` as an explicit enable that would undo a disable.
    """
    state = {code: bool(desired.get(code, True)) for code in TOGGLEABLE_CODES}
    source = explicit if explicit is not None else desired

    explicit_on = {code for code, on in source.items() if on and code in TOGGLEABLE_CODES}
    explicit_off = {code for code, on in source.items() if not on and code in TOGGLEABLE_CODES}

    must_on: set[str] = set(explicit_on)
    for code in list(explicit_on):
        must_on.update(transitive_prerequisites(code))

    must_off: set[str] = set(explicit_off)
    for code in list(explicit_off):
        must_off.update(transitive_dependents(code))

    for code in TOGGLEABLE_CODES:
        if code in must_on:
            state[code] = True
        elif code in must_off:
            state[code] = False

    return state


def validate_desired(desired: dict[str, bool]) -> None:
    unknown = sorted(set(desired) - ALL_CODES)
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown module code(s): {', '.join(unknown)}",
        )
    for code, enabled in desired.items():
        if code in ALWAYS_ON_CODES and not enabled:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Module '{code}' is always on and cannot be disabled",
            )


@dataclass
class ModuleChangeResult:
    before: dict[str, bool]
    after: dict[str, bool]
    changed: dict[str, bool] = field(default_factory=dict)


def _rows_to_map(rows: list[TenantModule]) -> dict[str, bool]:
    base = default_modules_map(enabled=True)
    for row in rows:
        if row.module_code in base:
            base[row.module_code] = bool(row.enabled)
    return base


def get_modules_map(db: Session, tenant_id: str | None = None) -> dict[str, bool]:
    tid = tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    cached = cache_get(_cache_key(tid))
    if isinstance(cached, dict):
        return {c: bool(cached.get(c, True)) for c in TOGGLEABLE_CODES}

    rows = list(
        db.scalars(select(TenantModule).where(TenantModule.tenant_id == tid)).all()
    )
    mapping = _rows_to_map(rows)
    # Missing rows (pre-backfill) → treat as enabled
    cache_set(_cache_key(tid), mapping, ttl=CACHE_TTL_SECONDS)
    return mapping


def get_enabled_modules(db: Session, tenant_id: str | None = None) -> set[str]:
    mapping = get_modules_map(db, tenant_id)
    enabled = {code for code, on in mapping.items() if on}
    enabled |= set(ALWAYS_ON_CODES)
    return enabled


def module_enabled(db: Session, code: str, tenant_id: str | None = None) -> bool:
    if code in ALWAYS_ON_CODES:
        return True
    if code not in TOGGLEABLE_CODES:
        return True
    return bool(get_modules_map(db, tenant_id).get(code, True))


def assert_module(db: Session, code: str, tenant_id: str | None = None) -> None:
    if not module_enabled(db, code, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"module_disabled:{code}",
        )


def ensure_tenant_modules(
    db: Session,
    tenant_id: str,
    *,
    desired: dict[str, bool] | None = None,
    actor_id: str | None = None,
) -> dict[str, bool]:
    """Ensure rows exist for all toggleable modules; optionally apply desired map."""
    existing = {
        row.module_code: row
        for row in db.scalars(
            select(TenantModule).where(TenantModule.tenant_id == tenant_id)
        ).all()
    }
    effective = resolve_effective(desired) if desired is not None else default_modules_map(enabled=True)
    now = datetime.now(timezone.utc)
    for code in TOGGLEABLE_CODES:
        enabled = effective[code]
        row = existing.get(code)
        if row is None:
            db.add(
                TenantModule(
                    tenant_id=tenant_id,
                    module_code=code,
                    enabled=enabled,
                    updated_at=now,
                    updated_by=actor_id,
                )
            )
        elif desired is not None and row.enabled != enabled:
            row.enabled = enabled
            row.updated_at = now
            row.updated_by = actor_id
    db.flush()
    bust_modules_cache(tenant_id)
    return effective


def set_modules(
    db: Session,
    tenant_id: str,
    desired: dict[str, bool],
    *,
    actor_id: str | None = None,
) -> ModuleChangeResult:
    validate_desired(desired)
    # Ignore always-on keys in desired; only toggleable matter
    toggle_desired = {k: v for k, v in desired.items() if k in TOGGLEABLE_CODES}
    before = get_modules_map(db, tenant_id)
    # Merge with current so partial updates work
    merged = {**before, **toggle_desired}
    after = resolve_effective(merged, explicit=toggle_desired)
    ensure_tenant_modules(db, tenant_id, desired=after, actor_id=actor_id)
    changed = {k: after[k] for k in TOGGLEABLE_CODES if before.get(k) != after[k]}
    return ModuleChangeResult(before=before, after=after, changed=changed)
