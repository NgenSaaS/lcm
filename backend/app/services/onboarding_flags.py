"""Helpers for tenant onboarding checklist flags."""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.models.billing import TenantOnboarding
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def mark_onboarding(db: Session, **flags: bool) -> None:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    row = db.get(TenantOnboarding, tid)
    if row is None:
        row = TenantOnboarding(tenant_id=tid)
        db.add(row)
    changed = False
    for key, val in flags.items():
        if val and hasattr(row, key) and not getattr(row, key):
            setattr(row, key, True)
            changed = True
    if changed:
        db.flush()
