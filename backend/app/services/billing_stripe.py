"""Stripe checkout and webhook helpers."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.models.billing import Plan, StripeWebhookEvent, TenantSubscription
from app.models.tenant import Tenant

_log = logging.getLogger(__name__)


def _stripe():
    import stripe

    settings = get_settings()
    if not settings.stripe_secret_key:
        raise RuntimeError("STRIPE_SECRET_KEY not configured")
    stripe.api_key = settings.stripe_secret_key
    return stripe


def ensure_subscription_row(db: Session, tenant_id: str, plan_code: str = "starter") -> TenantSubscription:
    row = db.scalar(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id))
    if row:
        return row
    row = TenantSubscription(
        id=new_id(),
        tenant_id=tenant_id,
        plan_code=plan_code if db.get(Plan, plan_code) else "starter",
        status="trialing",
        trial_ends_at=datetime.now(timezone.utc) + timedelta(days=14),
    )
    db.add(row)
    db.flush()
    return row


def create_checkout_session(
    db: Session,
    tenant: Tenant,
    plan_code: str,
    *,
    for_tenant_app: bool = False,
) -> str:
    """Return Stripe Checkout Session URL."""
    stripe = _stripe()
    settings = get_settings()
    plan = db.get(Plan, plan_code)
    if not plan or not plan.stripe_price_id:
        # Fall back to env price ids
        price = {
            "starter": settings.stripe_price_starter,
            "growth": settings.stripe_price_growth,
            "business": settings.stripe_price_business,
        }.get(plan_code, "")
        if plan:
            plan.stripe_price_id = price or plan.stripe_price_id
        if not price:
            raise ValueError("Stripe price not configured for plan")
        price_id = price
    else:
        price_id = plan.stripe_price_id

    sub = ensure_subscription_row(db, tenant.id, plan_code)
    customer_id = sub.stripe_customer_id
    if not customer_id:
        customer = stripe.Customer.create(
            name=tenant.name,
            metadata={"tenant_id": tenant.id, "tenant_slug": tenant.slug},
        )
        customer_id = customer["id"]
        sub.stripe_customer_id = customer_id
        db.flush()

    root = (settings.root_url or "").rstrip("/")
    if not root:
        domain = (settings.root_domain or "localhost").lstrip(".")
        root = f"https://{tenant.slug}.{domain}"
    if for_tenant_app:
        success = f"{root}/dashboard?checkout=success"
        cancel = f"{root}/dashboard?checkout=cancel"
    else:
        success = f"{root}/platform?checkout=success"
        cancel = f"{root}/platform?checkout=cancel"
    session = stripe.checkout.Session.create(
        mode="subscription",
        customer=customer_id,
        line_items=[{"price": price_id, "quantity": 1}],
        success_url=success,
        cancel_url=cancel,
        metadata={"tenant_id": tenant.id, "plan_code": plan_code},
        client_reference_id=tenant.id,
    )
    db.commit()
    return session["url"]


def _promote_tenant_to_production(db: Session, tenant_id: str | None) -> None:
    if not tenant_id:
        return
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        return
    tenant.mode = "production"
    tenant.expires_at = None
    tenant.trial_ends_at = None
    if tenant.created_via in ("self_serve", "platform", "convert"):
        tenant.created_via = "convert"
    if tenant.status == "suspended":
        tenant.status = "active"


def process_stripe_event(db: Session, event: dict) -> None:
    eid = event.get("id") or ""
    if not eid:
        return
    if db.get(StripeWebhookEvent, eid):
        return
    etype = event.get("type") or ""
    data = (event.get("data") or {}).get("object") or {}
    tenant_id = None
    if etype.startswith("customer.subscription"):
        tenant_id = (data.get("metadata") or {}).get("tenant_id")
        sub_id = data.get("id")
        status_map = {
            "active": "active",
            "trialing": "trialing",
            "past_due": "past_due",
            "canceled": "canceled",
            "unpaid": "past_due",
            "paused": "paused",
        }
        st = status_map.get(data.get("status") or "", data.get("status") or "active")
        row = None
        if sub_id:
            row = db.scalar(
                select(TenantSubscription).where(
                    TenantSubscription.stripe_subscription_id == sub_id
                )
            )
        if row is None and tenant_id:
            row = db.scalar(
                select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id)
            )
        if row:
            row.status = st
            row.stripe_subscription_id = sub_id or row.stripe_subscription_id
            if data.get("current_period_end"):
                row.current_period_end = datetime.fromtimestamp(
                    int(data["current_period_end"]), tz=timezone.utc
                )
            if st == "past_due":
                row.grace_until = datetime.now(timezone.utc) + timedelta(days=7)
            if st == "active":
                row.trial_ends_at = None
                _promote_tenant_to_production(db, row.tenant_id)
            plan_code = (data.get("metadata") or {}).get("plan_code")
            if plan_code and db.get(Plan, plan_code):
                row.plan_code = plan_code
    elif etype == "checkout.session.completed":
        tenant_id = (data.get("metadata") or {}).get("tenant_id") or data.get(
            "client_reference_id"
        )
        plan_code = (data.get("metadata") or {}).get("plan_code") or "starter"
        if tenant_id:
            row = ensure_subscription_row(db, tenant_id, plan_code)
            row.status = "active"
            row.plan_code = plan_code if db.get(Plan, plan_code) else row.plan_code
            row.trial_ends_at = None
            if data.get("subscription"):
                row.stripe_subscription_id = str(data["subscription"])
            if data.get("customer"):
                row.stripe_customer_id = str(data["customer"])
            _promote_tenant_to_production(db, tenant_id)

    db.add(
        StripeWebhookEvent(
            id=eid,
            type=etype,
            payload_summary=f"tenant={tenant_id}",
        )
    )
    db.commit()
