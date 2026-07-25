"""Plan entitlements and subscription gate."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import User
from app.models.billing import Plan, TenantSubscription
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def _now() -> datetime:
    return datetime.now(timezone.utc)


def get_subscription(db: Session, tenant_id: str | None = None) -> TenantSubscription | None:
    tid = tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    return db.scalar(select(TenantSubscription).where(TenantSubscription.tenant_id == tid))


def get_plan(db: Session, plan_code: str | None) -> Plan | None:
    if not plan_code:
        return None
    return db.get(Plan, plan_code)


def subscription_is_usable(sub: TenantSubscription | None) -> bool:
    if sub is None:
        # No row: allow when enforcement is off (legacy / tests)
        return not get_settings().billing_enforce_subscriptions
    if sub.status in ("active", "trialing"):
        if sub.status == "trialing" and sub.trial_ends_at and sub.trial_ends_at < _now():
            return False
        return True
    if sub.status == "past_due":
        if sub.grace_until and sub.grace_until >= _now():
            return True
        return False
    return False


def assert_subscription_active(db: Session, tenant_id: str | None = None) -> None:
    if not get_settings().billing_enforce_subscriptions:
        return
    tid = tenant_id or get_current_tenant_id()
    if not tid:
        return
    sub = get_subscription(db, tid)
    if not subscription_is_usable(sub):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="subscription_inactive",
        )


def feature_enabled(db: Session, feature: str, tenant_id: str | None = None) -> bool:
    sub = get_subscription(db, tenant_id)
    if sub is None:
        return True
    plan = get_plan(db, sub.plan_code)
    if not plan:
        return True
    feats = plan.features or {}
    return bool(feats.get(feature, False))


def assert_feature(db: Session, feature: str, tenant_id: str | None = None) -> None:
    if not get_settings().billing_enforce_subscriptions:
        return
    if not feature_enabled(db, feature, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"feature_not_in_plan:{feature}",
        )


def assert_seat_available(db: Session, tenant_id: str | None = None) -> None:
    if not get_settings().billing_enforce_subscriptions:
        return
    tid = tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    sub = get_subscription(db, tid)
    plan = get_plan(db, sub.plan_code if sub else "growth")
    limit = plan.seat_limit if plan else 20
    count = int(
        db.scalar(
            select(func.count()).select_from(User).where(
                User.tenant_id == tid,
                User.role != "client_portal",
            )
        )
        or 0
    )
    if count >= limit:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="seat_limit_reached",
        )
