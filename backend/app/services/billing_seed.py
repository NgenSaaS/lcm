"""Seed plans and per-tenant subscription/onboarding rows."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.billing import Plan, TenantOnboarding, TenantSubscription

_PLANS = (
    (
        "starter",
        "Starter",
        5,
        {
            "bulk_import": True,
            "branding": True,
            "reports": False,
            "api_access": False,
            "sso": False,
            "audit_log": True,
        },
        10,
    ),
    (
        "growth",
        "Growth",
        20,
        {
            "bulk_import": True,
            "branding": True,
            "reports": True,
            "api_access": False,
            "sso": False,
            "audit_log": True,
        },
        20,
    ),
    (
        "business",
        "Business",
        100,
        {
            "bulk_import": True,
            "branding": True,
            "reports": True,
            "api_access": True,
            "sso": True,
            "audit_log": True,
        },
        30,
    ),
)


def ensure_plans(db: Session) -> None:
    for code, name, seats, features, sort_order in _PLANS:
        row = db.get(Plan, code)
        if row is None:
            db.add(
                Plan(
                    code=code,
                    name=name,
                    seat_limit=seats,
                    features=features,
                    sort_order=sort_order,
                )
            )
        else:
            row.name = name
            row.seat_limit = seats
            row.features = features
            row.sort_order = sort_order
    db.flush()


def ensure_tenant_billing(
    db: Session,
    tenant_id: str,
    *,
    plan_code: str | None = None,
    status: str = "trialing",
) -> TenantSubscription:
    ensure_plans(db)
    code = (plan_code or "growth").strip().lower()
    if db.get(Plan, code) is None:
        code = "growth"
    sub = db.scalar(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id))
    if sub is None:
        trial_end = datetime.now(timezone.utc) + timedelta(days=30)
        sub = TenantSubscription(
            id=new_id(),
            tenant_id=tenant_id,
            plan_code=code,
            status=status,
            trial_ends_at=trial_end if status == "trialing" else None,
        )
        db.add(sub)
    if db.get(TenantOnboarding, tenant_id) is None:
        db.add(TenantOnboarding(tenant_id=tenant_id))
    db.flush()
    return sub
