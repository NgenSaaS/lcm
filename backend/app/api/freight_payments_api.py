"""Freight invoice payment links (Razorpay) + webhook — distinct from /api/billing Stripe SaaS."""
from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud import invoice as invoice_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.models.invoice import Invoice
from app.services import freight_payments as fp
from app.tenant_context import apply_rls_session, set_tenant_context

log = logging.getLogger(__name__)

router = APIRouter(dependencies=[Depends(require_module("invoices"))])
webhook_router = APIRouter()


@router.post("/{invoice_id}/payment-link")
def create_invoice_payment_link(
    invoice_id: str,
    user: StaffUser,
    db: Session = Depends(get_db),
):
    """Create a Razorpay payment link for outstanding invoice balance."""
    row = invoice_crud.get_invoice(db, invoice_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    try:
        intent = fp.create_payment_link(db, invoice=inv, actor_user_id=user.id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return {
        "id": intent.id,
        "invoiceId": invoice_id,
        "paymentUrl": intent.payment_url,
        "amount": float(intent.amount),
        "currency": intent.currency,
        "status": intent.status,
        "provider": intent.provider,
        "providerRef": intent.provider_ref,
    }


@webhook_router.post("/webhooks/razorpay")
async def razorpay_freight_webhook(request: Request, db: Session = Depends(get_db)):
    """Razorpay webhook for freight payment links (CSRF-exempt)."""
    body = await request.body()
    sig = request.headers.get("X-Razorpay-Signature")
    settings = get_settings()
    secret_set = bool((settings.razorpay_webhook_secret or "").strip())
    is_prod = (settings.environment or "").lower() == "production"
    if secret_set or is_prod:
        if not fp.verify_webhook_signature(body, sig):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid signature")

    try:
        event = json.loads(body.decode("utf-8") or "{}")
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail="Invalid JSON") from e

    etype = str(event.get("event") or "")
    payload = event.get("payload") or {}
    entity = None
    if "payment_link" in payload:
        entity = (payload.get("payment_link") or {}).get("entity") or {}
    elif "payment" in payload:
        entity = (payload.get("payment") or {}).get("entity") or {}

    intent = None
    if isinstance(entity, dict):
        notes = entity.get("notes") if isinstance(entity.get("notes"), dict) else {}
        intent = fp.find_intent_by_notes(db, notes)
        if not intent:
            pref = str(entity.get("id") or entity.get("payment_link_id") or "")
            if pref:
                intent = fp.find_intent_by_provider_ref(db, pref)

    if not intent:
        log.info("Razorpay webhook ignored event=%s (no matching intent)", etype)
        return {"ok": True, "matched": False}

    if intent.status == "paid":
        return {"ok": True, "matched": True, "alreadyPaid": True}

    if etype.endswith(".paid") or etype.endswith(".captured") or "paid" in etype:
        set_tenant_context(tenant_id=intent.tenant_id)
        apply_rls_session(db, intent.tenant_id)
        pay_id = None
        if isinstance(entity, dict):
            pay_id = str(entity.get("payment_id") or entity.get("id") or "") or None
        inv = fp.apply_payment_paid(db, intent=intent, provider_payment_id=pay_id)
        return {"ok": True, "matched": True, "invoiceId": inv.id if inv else None}

    return {"ok": True, "matched": True, "ignoredEvent": etype}
