"""Freight invoice payments via Razorpay Payment Links (not Stripe SaaS billing)."""
from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.models.freight_payment import FreightPaymentIntent
from app.models.invoice import Invoice
from app.services.audit import record_audit
from app.services.webhooks import emit_webhook
from app.tenant_context import get_current_tenant_id

_log = logging.getLogger(__name__)
_RAZORPAY_API = "https://api.razorpay.com/v1"


def _auth() -> tuple[str, str]:
    s = get_settings()
    key = (s.razorpay_key_id or "").strip()
    secret = (s.razorpay_key_secret or "").strip()
    if not key or not secret:
        raise ValueError("Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)")
    return key, secret


def create_payment_link(
    db: Session,
    *,
    invoice: Invoice,
    actor_user_id: str | None = None,
) -> FreightPaymentIntent:
    """Create a Razorpay payment link for the invoice due amount and persist intent."""
    due = float(invoice.due_amount or 0)
    total = float(invoice.total_amount or 0)
    paid = float(invoice.paid_amount or 0)
    amount = due if due > 0 else max(0.0, total - paid)
    if amount <= 0:
        raise ValueError("Invoice has no outstanding amount to collect")

    currency = (invoice.currency_code or "INR").upper()
    # Razorpay expects amount in paise for INR
    amount_minor = int(round(amount * 100))
    if amount_minor < 100:
        raise ValueError("Amount too small for Razorpay (minimum 1.00)")

    tid = invoice.tenant_id or get_current_tenant_id() or ""
    intent_id = new_id()
    key, secret = _auth()
    payload = {
        "amount": amount_minor,
        "currency": currency,
        "accept_partial": False,
        "description": f"Invoice {invoice.invoice_id or invoice.id}",
        "reference_id": intent_id[:40],
        "notes": {
            "invoice_id": invoice.id,
            "tenant_id": tid,
            "lcm_intent_id": intent_id,
        },
    }
    with httpx.Client(timeout=30.0) as client:
        r = client.post(
            f"{_RAZORPAY_API}/payment_links",
            json=payload,
            auth=(key, secret),
        )
        if r.status_code >= 400:
            _log.warning("Razorpay payment_link error: %s %s", r.status_code, r.text)
            raise ValueError(f"Razorpay error: {r.text[:300]}")
        data = r.json()

    intent = FreightPaymentIntent(
        id=intent_id,
        tenant_id=tid,
        invoice_id=invoice.id,
        provider="razorpay",
        provider_ref=str(data.get("id") or ""),
        amount=amount,
        currency=currency,
        status=str(data.get("status") or "created"),
        payment_url=str(data.get("short_url") or data.get("url") or "") or None,
    )
    db.add(intent)
    db.flush()
    record_audit(
        db,
        action="invoice.payment_link_created",
        actor_user_id=actor_user_id,
        tenant_id=tid,
        resource_type="invoice",
        resource_id=invoice.id,
        metadata={"provider": "razorpay", "intent_id": intent_id, "amount": amount},
    )
    db.commit()
    db.refresh(intent)
    return intent


def verify_webhook_signature(body: bytes, signature: str | None) -> bool:
    secret = (get_settings().razorpay_webhook_secret or "").strip()
    if not secret or not signature:
        return False
    digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(digest, signature)


def apply_payment_paid(
    db: Session,
    *,
    intent: FreightPaymentIntent,
    provider_payment_id: str | None = None,
) -> Invoice | None:
    """Mark intent + invoice paid and emit invoice.paid webhook."""
    inv = db.get(Invoice, intent.invoice_id)
    if not inv:
        return None
    amount = float(intent.amount)
    inv.paid_amount = float(inv.paid_amount or 0) + amount
    total = float(inv.total_amount or 0)
    inv.due_amount = max(0.0, round(total - float(inv.paid_amount), 2))
    if inv.due_amount <= 0.009:
        inv.payment_status_code = "Paid"
        inv.due_amount = 0
    inv.payment_method = "Razorpay"
    intent.status = "paid"
    intent.paid_at = datetime.now(timezone.utc)
    if provider_payment_id:
        intent.provider_ref = provider_payment_id
    record_audit(
        db,
        action="invoice.paid",
        tenant_id=intent.tenant_id,
        resource_type="invoice",
        resource_id=inv.id,
        metadata={"provider": "razorpay", "amount": amount, "intent_id": intent.id},
    )
    emit_webhook(
        db,
        intent.tenant_id,
        "invoice.paid",
        {
            "id": inv.id,
            "invoiceId": inv.invoice_id,
            "amount": amount,
            "currency": intent.currency,
            "paidAmount": float(inv.paid_amount),
            "paymentStatus": inv.payment_status_code,
        },
    )
    try:
        from app.services import accounting_sync as acct

        acct.maybe_enqueue_invoice(
            db,
            inv,
            trigger="paid",
            extra={
                "amount": amount,
                "currency": intent.currency,
                "paymentIntentId": intent.id,
            },
        )
    except Exception:
        _log.debug("accounting sync enqueue skipped", exc_info=True)
    client_id = inv.client_id
    invoice_label = inv.invoice_id or inv.id
    db.commit()
    db.refresh(inv)

    try:
        from app.models.client import Client
        from app.services import notifications as notif

        cli = db.get(Client, client_id) if client_id else None
        phone = (cli.phone if cli else None) or ""
        if phone.strip():
            notif.enqueue_notification(
                db,
                channel="sms",
                template_code="invoice_paid",
                to_address=phone.strip(),
                payload={"invoiceId": invoice_label, "amount": amount},
                send_now=True,
            )
    except Exception:
        _log.debug("invoice_paid notify skipped", exc_info=True)

    return inv


def find_intent_by_provider_ref(db: Session, provider_ref: str) -> FreightPaymentIntent | None:
    from sqlalchemy import select

    return db.scalars(
        select(FreightPaymentIntent).where(FreightPaymentIntent.provider_ref == provider_ref)
    ).first()


def find_intent_by_notes(db: Session, notes: dict[str, Any] | None) -> FreightPaymentIntent | None:
    if not notes:
        return None
    iid = str(notes.get("lcm_intent_id") or "").strip()
    if not iid:
        return None
    return db.get(FreightPaymentIntent, iid)
