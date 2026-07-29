"""Billing webhooks and tenant billing portal helpers."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import PlatformAdmin, SettingsEditUser
from app.models import Tenant
from app.services.billing_stripe import create_checkout_session, process_stripe_event
from app.services.entitlements import get_plan, get_subscription

_log = logging.getLogger(__name__)
router = APIRouter()


class CheckoutBody(BaseModel):
    plan_code: str = Field(default="starter", alias="planCode")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.post("/webhooks/stripe", include_in_schema=False)
async def stripe_webhook(request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    payload = await request.body()
    sig = request.headers.get("stripe-signature") or ""
    if not settings.stripe_webhook_secret:
        raise HTTPException(status_code=503, detail="Stripe webhooks not configured")
    try:
        import stripe

        stripe.api_key = settings.stripe_secret_key
        event = stripe.Webhook.construct_event(
            payload, sig, settings.stripe_webhook_secret
        )
    except Exception as e:
        _log.warning("stripe webhook verify failed: %s", e)
        raise HTTPException(status_code=400, detail="Invalid webhook") from e
    process_stripe_event(db, event if isinstance(event, dict) else event.to_dict())
    return {"received": True}


@router.post("/platform/tenants/{tenant_id}/checkout")
def platform_checkout(
    tenant_id: str,
    body: CheckoutBody,
    _admin: PlatformAdmin,
    db: Session = Depends(get_db),
):
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    try:
        url = create_checkout_session(db, tenant, body.plan_code)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"url": url}


@router.get("/subscription")
def my_subscription(_user: SettingsEditUser, db: Session = Depends(get_db)):
    from app.tenant_context import get_current_tenant_id

    tid = get_current_tenant_id()
    tenant = db.get(Tenant, tid) if tid else None
    sub = get_subscription(db)
    mode = (getattr(tenant, "mode", None) or "production") if tenant else "production"
    expires_at = getattr(tenant, "expires_at", None) if tenant else None
    if expires_at is None and sub is not None:
        expires_at = sub.trial_ends_at
    if not sub and not tenant:
        return {"subscription": None}
    plan = get_plan(db, sub.plan_code) if sub else None
    return {
        "subscription": {
            "planCode": sub.plan_code if sub else (tenant.plan if tenant else None),
            "status": sub.status if sub else None,
            "trialEndsAt": sub.trial_ends_at if sub else None,
            "graceUntil": sub.grace_until if sub else None,
            "currentPeriodEnd": sub.current_period_end if sub else None,
            "seatLimit": plan.seat_limit if plan else None,
            "features": plan.features if plan else {},
            "mode": mode,
            "expiresAt": expires_at,
            "createdVia": getattr(tenant, "created_via", None) if tenant else None,
        }
    }


@router.post("/checkout")
def tenant_checkout(
    body: CheckoutBody,
    _user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    """Tenant-admin Stripe Checkout to convert sandbox/audit → production."""
    from app.tenant_context import get_current_tenant_id

    tid = get_current_tenant_id()
    tenant = db.get(Tenant, tid) if tid else None
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    try:
        url = create_checkout_session(db, tenant, body.plan_code, for_tenant_app=True)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"url": url}
