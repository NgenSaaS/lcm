"""Resolve cross-entity references during bulk import (id, email, or display code)."""
from __future__ import annotations

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Client, Enquiry, Invoice, Quotation, User


def _pick_ref(row: dict[str, Any], *keys: str) -> str | None:
    for k in keys:
        v = row.get(k)
        if v is None:
            continue
        s = str(v).strip()
        if s:
            return s
    return None


def resolve_client_id(db: Session, row: dict[str, Any]) -> str:
    ref = _pick_ref(row, "clientRef", "clientId", "clientEmail")
    if not ref:
        raise ValueError("clientId or clientEmail is required")
    if "@" in ref:
        cid = db.scalar(select(Client.id).where(func.lower(Client.email) == ref.lower()).limit(1))
        if not cid:
            raise ValueError(f"client not found for email: {ref}")
        return cid
    if db.get(Client, ref):
        return ref
    raise ValueError(f"client not found: {ref}")


def resolve_enquiry(db: Session, ref: str) -> Enquiry:
    r = ref.strip()
    if not r:
        raise ValueError("enquiryRef is required")
    row = db.scalar(
        select(Enquiry).where(or_(Enquiry.id == r, Enquiry.enquiry_id == r)).limit(1)
    )
    if not row:
        raise ValueError(f"enquiry not found: {r}")
    return row


def resolve_quotation(db: Session, ref: str) -> Quotation:
    r = ref.strip()
    if not r:
        raise ValueError("quoteRef is required")
    row = db.scalar(
        select(Quotation).where(or_(Quotation.id == r, Quotation.quote_id == r)).limit(1)
    )
    if not row:
        raise ValueError(f"quotation not found: {r}")
    return row


def resolve_invoice(db: Session, ref: str) -> Invoice:
    r = ref.strip()
    if not r:
        raise ValueError("invoiceRef is required")
    row = db.scalar(
        select(Invoice).where(or_(Invoice.id == r, Invoice.invoice_id == r)).limit(1)
    )
    if not row:
        raise ValueError(f"invoice not found: {r}")
    return row


def resolve_invoice_for_bl(
    db: Session,
    row: dict[str, Any],
    *,
    client_id: str | None = None,
) -> Invoice:
    inv_ref = _pick_ref(row, "invoiceRef", "invoiceId")
    if inv_ref:
        return resolve_invoice(db, inv_ref)

    quote_ref = _pick_ref(row, "quoteRef", "quoteId")
    if not quote_ref:
        raise ValueError("invoiceRef or quoteRef is required")

    quote = resolve_quotation(db, quote_ref)
    cid = client_id or resolve_client_id(db, row)
    if quote.client_id and quote.client_id != cid:
        raise ValueError("clientId does not match the quotation client")

    inv = db.scalar(
        select(Invoice)
        .where(Invoice.client_id == cid, Invoice.quote_id_text == quote.id)
        .order_by(Invoice.created_at.desc())
        .limit(1)
    )
    if not inv:
        raise ValueError(
            f"no invoice found for quoteRef {quote_ref!r} and client {cid!r} — import the invoice first"
        )
    return inv


def resolve_user_ids(db: Session, raw: str | None) -> list[str]:
    """Resolve comma-separated user record ids or emails."""
    if not raw or not str(raw).strip():
        return []
    out: list[str] = []
    for part in str(raw).split(","):
        p = part.strip()
        if not p:
            continue
        if "@" in p:
            uid = db.scalar(select(User.id).where(func.lower(User.email) == p.lower()).limit(1))
            if not uid:
                raise ValueError(f"pricing user not found: {p}")
            out.append(uid)
            continue
        if not db.get(User, p):
            raise ValueError(f"pricing user not found: {p}")
        out.append(p)
    return out
