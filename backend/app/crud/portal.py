"""Client-scoped read queries for portal users."""
from __future__ import annotations

from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.services.portal_serialize import (
    enquiry_for_portal,
    enquiry_list_item,
    invoice_for_portal,
    invoice_list_item,
    quotation_for_portal,
    quotation_list_item,
)
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def _client_id(user) -> str:
    cid = getattr(user, "client_id", None)
    if not cid:
        raise ValueError("portal user missing client_id")
    return str(cid)


def _tenant_id(user) -> str:
    tid = getattr(user, "tenant_id", None) or get_current_tenant_id() or DEFAULT_TENANT_ID
    return str(tid)


def list_enquiries_portal(db: Session, user) -> list[dict[str, Any]]:
    cid = _client_id(user)
    tid = _tenant_id(user)
    rows = db.execute(
        text(
            """
            SELECT ve.id, ve.data
            FROM v_enquiries ve
            INNER JOIN enquiries e ON e.id = ve.id
            WHERE e.client_id = :cid AND e.tenant_id = :tid
            ORDER BY e.created_at DESC
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings()
    out = []
    for r in rows:
        full = dict(r["data"] or {})
        full["id"] = r["id"]
        out.append(enquiry_list_item(full))
    return out


def get_enquiry_portal(db: Session, user, enquiry_id: str) -> dict[str, Any] | None:
    cid = _client_id(user)
    tid = _tenant_id(user)
    row = db.execute(
        text(
            """
            SELECT ve.id FROM v_enquiries ve
            INNER JOIN enquiries e ON e.id = ve.id
            WHERE ve.id = :id AND e.client_id = :cid AND e.tenant_id = :tid
            """
        ),
        {"id": enquiry_id, "cid": cid, "tid": tid},
    ).first()
    if not row:
        return None
    full = enquiry_crud.get_enquiry(db, enquiry_id)
    if not full or str(full.get("clientId")) != cid:
        return None
    return enquiry_for_portal(full)


def list_quotations_portal(db: Session, user) -> list[dict[str, Any]]:
    cid = _client_id(user)
    tid = _tenant_id(user)
    rows = db.execute(
        text(
            """
            SELECT vq.id, vq.data
            FROM v_quotations vq
            INNER JOIN quotations q ON q.id = vq.id
            WHERE q.client_id = :cid AND q.tenant_id = :tid
            ORDER BY q.created_at DESC
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings()
    out = []
    for r in rows:
        full = dict(r["data"] or {})
        full["id"] = r["id"]
        out.append(quotation_list_item(full))
    return out


def get_quotation_portal(db: Session, user, quotation_id: str) -> dict[str, Any] | None:
    cid = _client_id(user)
    tid = _tenant_id(user)
    row = db.execute(
        text(
            """
            SELECT vq.id FROM v_quotations vq
            INNER JOIN quotations q ON q.id = vq.id
            WHERE vq.id = :id AND q.client_id = :cid AND q.tenant_id = :tid
            """
        ),
        {"id": quotation_id, "cid": cid, "tid": tid},
    ).first()
    if not row:
        return None
    full = quotation_crud.get_quotation(db, quotation_id)
    if not full or str(full.get("clientId")) != cid:
        return None
    return quotation_for_portal(full)


def list_invoices_portal(db: Session, user) -> list[dict[str, Any]]:
    cid = _client_id(user)
    tid = _tenant_id(user)
    rows = db.execute(
        text(
            """
            SELECT vi.id, vi.data
            FROM v_invoices vi
            INNER JOIN invoices inv ON inv.id = vi.id
            WHERE inv.client_id = :cid AND inv.tenant_id = :tid
            ORDER BY inv.created_at DESC
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings()
    out = []
    for r in rows:
        full = dict(r["data"] or {})
        full["id"] = r["id"]
        out.append(invoice_list_item(full))
    return out


def get_invoice_portal(db: Session, user, invoice_id: str) -> dict[str, Any] | None:
    cid = _client_id(user)
    tid = _tenant_id(user)
    row = db.execute(
        text(
            """
            SELECT vi.id FROM v_invoices vi
            INNER JOIN invoices inv ON inv.id = vi.id
            WHERE vi.id = :id AND inv.client_id = :cid AND inv.tenant_id = :tid
            """
        ),
        {"id": invoice_id, "cid": cid, "tid": tid},
    ).first()
    if not row:
        return None
    full = invoice_crud.get_invoice(db, invoice_id)
    if not full or str(full.get("clientId")) != cid:
        return None
    return invoice_for_portal(full)


def portal_report_bundle(db: Session, user) -> dict[str, Any]:
    """Full redacted entity lists for one client (reports computed client-side)."""
    cid = _client_id(user)
    tid = _tenant_id(user)
    enquiries = []
    for r in db.execute(
        text(
            """
            SELECT ve.id, ve.data FROM v_enquiries ve
            INNER JOIN enquiries e ON e.id = ve.id
            WHERE e.client_id = :cid AND e.tenant_id = :tid
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings():
        d = dict(r["data"] or {})
        d["id"] = r["id"]
        enquiries.append(enquiry_for_portal(d))

    quotations = []
    for r in db.execute(
        text(
            """
            SELECT vq.id, vq.data FROM v_quotations vq
            INNER JOIN quotations q ON q.id = vq.id
            WHERE q.client_id = :cid AND q.tenant_id = :tid
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings():
        d = dict(r["data"] or {})
        d["id"] = r["id"]
        quotations.append(quotation_for_portal(d))

    invoices = []
    for r in db.execute(
        text(
            """
            SELECT vi.id, vi.data FROM v_invoices vi
            INNER JOIN invoices inv ON inv.id = vi.id
            WHERE inv.client_id = :cid AND inv.tenant_id = :tid
            """
        ),
        {"cid": cid, "tid": tid},
    ).mappings():
        d = dict(r["data"] or {})
        d["id"] = r["id"]
        invoices.append(invoice_for_portal(d))

    return {"enquiries": enquiries, "quotations": quotations, "invoices": invoices}
