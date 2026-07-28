"""Create shipment tracking rows when an invoice becomes eligible (post-invoicing)."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models import Enquiry, Invoice, Quotation, Shipment
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

#: Default status for newly created shipment rows.
DEFAULT_TRACKING_STATUS = "to_be_picked_up"


def invoice_eligible_for_tracking(inv: Invoice) -> bool:
    """
    An invoice is eligible when it is tied to a client and has a payment status set
    (``Pending``, ``Paid``, or ``Overdue`` — i.e. the bill exists in the system).
    """
    if not inv.client_id:
        return False
    if not inv.payment_status_code:
        return False
    return True


def new_tracking_public_id() -> str:
    """URL-safe opaque id (no padding)."""
    import secrets

    return secrets.token_urlsafe(16).rstrip("=").replace("/", "_").replace("+", "-")[:48]


def _service_type_for_invoice(db: Session, inv: Invoice) -> str | None:
    qref = (inv.quote_id_text or "").strip()
    if not qref:
        return None
    q = db.get(Quotation, qref)
    if not q:
        q = db.scalars(select(Quotation).where(Quotation.quote_id == qref).limit(1)).first()
    if not q or not q.enquiry_id:
        return None
    enq = db.get(Enquiry, q.enquiry_id)
    return (enq.service_type_code if enq else None) or None


def ensure_shipment_for_invoice(
    db: Session,
    inv: Invoice,
    *,
    tracking_public_id: str | None = None,
) -> Shipment | None:
    """
    Idempotently create a ``Shipment`` for this invoice when eligible.
    Called within the same transaction as invoice create/update (after flush).
    """
    if not invoice_eligible_for_tracking(inv):
        return None
    existing = db.scalars(select(Shipment).where(Shipment.invoice_id == inv.id)).first()
    if existing:
        if not existing.service_type_code:
            existing.service_type_code = _service_type_for_invoice(db, inv)
        return existing
    tenant_id = inv.tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    row = Shipment(
        id=new_id(),
        tenant_id=tenant_id,
        tracking_public_id=(tracking_public_id or new_tracking_public_id()).strip(),
        client_id=inv.client_id,  # type: ignore[arg-type]
        invoice_id=inv.id,
        status_code=DEFAULT_TRACKING_STATUS,
        service_type_code=_service_type_for_invoice(db, inv),
        last_status_at=datetime.now(timezone.utc),
    )
    db.add(row)
    return row
