"""Enqueue SMS / WhatsApp notifications (Twilio / Meta Cloud API)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.models.notifications import NotificationOutbox
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)

TEMPLATES = frozenset(
    {"quote_ready", "invoice_due", "invoice_paid", "shipment_status"}
)


def enqueue_notification(
    db: Session,
    *,
    channel: str,
    template_code: str,
    to_address: str,
    payload: dict[str, Any] | None = None,
    send_now: bool = True,
) -> NotificationOutbox:
    if channel not in ("sms", "whatsapp"):
        raise ValueError("channel must be sms or whatsapp")
    if template_code not in TEMPLATES:
        raise ValueError(f"Unknown template_code: {template_code}")
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    row = NotificationOutbox(
        id=new_id(),
        tenant_id=tid,
        channel=channel,
        template_code=template_code,
        to_address=to_address.strip(),
        payload_json=payload or {},
        status="pending",
    )
    db.add(row)
    db.flush()
    if send_now:
        try:
            deliver_notification(db, row)
        except Exception as e:
            row.status = "failed"
            row.last_error = str(e)[:500]
            row.attempts = int(row.attempts or 0) + 1
            _log.warning("notification send failed: %s", e)
    db.commit()
    db.refresh(row)
    return row


def _render_body(template_code: str, payload: dict[str, Any]) -> str:
    if template_code == "quote_ready":
        return f"Your quotation {payload.get('quoteId', '')} is ready."
    if template_code == "invoice_due":
        return f"Invoice {payload.get('invoiceId', '')} is due. Amount: {payload.get('amount', '')}."
    if template_code == "invoice_paid":
        return f"Payment received for invoice {payload.get('invoiceId', '')}. Thank you."
    if template_code == "shipment_status":
        return (
            f"Shipment {payload.get('trackingId', '')} status: {payload.get('status', '')}."
        )
    return str(payload)


def deliver_notification(db: Session, row: NotificationOutbox) -> None:
    settings = get_settings()
    body = _render_body(row.template_code, row.payload_json or {})
    row.attempts = int(row.attempts or 0) + 1
    if row.channel == "sms":
        sid = (settings.twilio_account_sid or "").strip()
        token = (settings.twilio_auth_token or "").strip()
        frm = (settings.twilio_from_number or "").strip()
        if not (sid and token and frm):
            raise ValueError("Twilio SMS is not configured")
        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        with httpx.Client(timeout=20.0) as client:
            r = client.post(
                url,
                data={"To": row.to_address, "From": frm, "Body": body},
                auth=(sid, token),
            )
            if r.status_code >= 400:
                raise ValueError(r.text[:300])
    else:
        token = (settings.meta_whatsapp_token or "").strip()
        phone_id = (settings.meta_whatsapp_phone_number_id or "").strip()
        if not (token and phone_id):
            raise ValueError("Meta WhatsApp is not configured")
        url = f"https://graph.facebook.com/v19.0/{phone_id}/messages"
        with httpx.Client(timeout=20.0) as client:
            r = client.post(
                url,
                headers={"Authorization": f"Bearer {token}"},
                json={
                    "messaging_product": "whatsapp",
                    "to": row.to_address.lstrip("+"),
                    "type": "text",
                    "text": {"body": body},
                },
            )
            if r.status_code >= 400:
                raise ValueError(r.text[:300])
    row.status = "sent"
    row.sent_at = datetime.now(timezone.utc)
    row.last_error = None
