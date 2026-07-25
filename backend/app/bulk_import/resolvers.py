"""Resolve cross-entity references during bulk import (name, id, email, or display code)."""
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


def resolve_client_by_name(db: Session, name: str) -> str:
    n = name.strip()
    if not n:
        raise ValueError("clientName is required")
    rows = db.scalars(
        select(Client.id).where(
            or_(
                func.lower(Client.client_name) == n.lower(),
                func.lower(Client.company_name) == n.lower(),
            )
        )
    ).all()
    if not rows:
        raise ValueError(f"client not found: {n}")
    if len(rows) > 1:
        raise ValueError(f"multiple clients match name: {n}")
    return rows[0]


def resolve_client_id(db: Session, row: dict[str, Any]) -> str:
    name = _pick_ref(row, "clientName")
    if name:
        return resolve_client_by_name(db, name)

    ref = _pick_ref(row, "clientRef", "clientId", "clientEmail")
    if not ref:
        raise ValueError("clientName is required")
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


def resolve_invoice_for_bl(db: Session, row: dict[str, Any]) -> Invoice:
    inv_ref = _pick_ref(row, "invoiceRef", "invoiceId")
    if not inv_ref:
        raise ValueError("invoiceRef is required")
    inv = resolve_invoice(db, inv_ref)
    client_id = resolve_client_id(db, row)
    if inv.client_id and inv.client_id != client_id:
        raise ValueError("clientName does not match the linked invoice client")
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
            from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

            tid = get_current_tenant_id() or DEFAULT_TENANT_ID
            uid = db.scalar(
                select(User.id).where(
                    func.lower(User.email) == p.lower(),
                    User.tenant_id == tid,
                ).limit(1)
            )
            if not uid:
                raise ValueError(f"pricing user not found: {p}")
            out.append(uid)
            continue
        u = db.get(User, p)
        if not u:
            raise ValueError(f"pricing user not found: {p}")
        from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

        tid = get_current_tenant_id() or DEFAULT_TENANT_ID
        if u.tenant_id and u.tenant_id != tid:
            raise ValueError(f"pricing user not found: {p}")
        out.append(p)
    return out
