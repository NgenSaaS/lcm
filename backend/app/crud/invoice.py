"""Invoice CRUD — reads from ``v_invoices``, writes to ``invoices`` + ``invoice_items``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList, clamp_limit, clamp_offset
from app.models import Invoice, InvoiceItem
from app.services.shipment_lifecycle import ensure_shipment_for_invoice
from app.redis_cache import cache_delete, cache_get, cache_set
from app.schemas.invoice import InvoiceItemWrite, InvoiceWrite

from app.crud.ids import new_id

_LIST_KEY = "crm:invoices:list"


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def count_invoices(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(Invoice)) or 0)


def list_invoices_page(db: Session, *, limit: int, offset: int) -> PaginatedList:
    limit = clamp_limit(limit)
    offset = clamp_offset(offset)
    total = count_invoices(db)
    rows = db.execute(
        text(
            "SELECT id, data FROM v_invoices ORDER BY created_at DESC LIMIT :limit OFFSET :offset"
        ),
        {"limit": limit, "offset": offset},
    ).mappings()
    items = [_view_row_to_api(r["id"], r["data"]) for r in rows]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def list_invoices(db: Session) -> list[dict[str, Any]]:
    """First page only (legacy callers). Prefer ``list_invoices_page`` at scale."""
    return list_invoices_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def get_invoice(db: Session, invoice_id: str) -> dict[str, Any] | None:
    row = db.execute(
        text("SELECT id, data FROM v_invoices WHERE id = :id"),
        {"id": invoice_id},
    ).mappings().first()
    if not row:
        return None
    return _view_row_to_api(row["id"], row["data"])


def _n(v: str | None) -> str | None:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    return v


def _apply_parent(inv: Invoice, p: InvoiceWrite) -> None:
    inv.invoice_id = _n(p.invoice_id)
    inv.client_id = _n(p.client_id)
    inv.quote_id_text = _n(p.quote_id)
    inv.billing_address = p.billing_address
    inv.total_amount = p.total_amount
    inv.paid_amount = p.paid_amount
    inv.due_amount = p.due_amount
    inv.payment_status_code = _n(p.payment_status)
    inv.payment_method = _n(p.payment_method)
    inv.currency_code = _n(p.currency)
    inv.due_date = _n(p.due_date)
    now = datetime.now(timezone.utc)
    inv.updated_at = now
    if inv.created_at is None:  # type: ignore[comparison-overlap]
        inv.created_at = now


def _replace_items(db: Session, invoice_id: str, items: list[Any]) -> None:
    db.execute(delete(InvoiceItem).where(InvoiceItem.invoice_id == invoice_id))
    for i, it in enumerate(items or []):
        if isinstance(it, InvoiceItemWrite):
            iw = it
        else:
            iw = InvoiceItemWrite.model_validate(it)
        iid = _n(iw.id) or new_id()
        db.add(
            InvoiceItem(
                id=iid,
                invoice_id=invoice_id,
                position=i,
                name=iw.name,
                quantity=iw.quantity,
                price=iw.price,
                tax_percent=iw.tax_percent,
            )
        )


def stage_invoice(db: Session, p: InvoiceWrite, *, ensure_shipment: bool = True) -> str:
    iid = (p.id or "").strip() or new_id()
    inv = Invoice(id=iid)
    _apply_parent(inv, p)
    db.add(inv)
    _replace_items(db, iid, p.items)
    if ensure_shipment:
        db.flush()
        ensure_shipment_for_invoice(db, inv)
    return iid


def create_invoice(db: Session, p: InvoiceWrite) -> dict[str, Any]:
    iid = (p.id or "").strip() or new_id()
    inv = Invoice(id=iid)
    _apply_parent(inv, p)
    db.add(inv)
    _replace_items(db, iid, p.items)
    db.flush()
    ensure_shipment_for_invoice(db, inv)
    db.commit()
    db.refresh(inv)
    cache_delete(_LIST_KEY)
    g = get_invoice(db, iid)
    assert g is not None
    return g


def replace_invoice(db: Session, invoice_id: str, p: InvoiceWrite) -> dict[str, Any] | None:
    inv = db.get(Invoice, invoice_id)
    if not inv:
        return None
    _apply_parent(inv, p)
    _replace_items(db, invoice_id, p.items)
    db.flush()
    ensure_shipment_for_invoice(db, inv)
    db.commit()
    db.refresh(inv)
    cache_delete(_LIST_KEY)
    g = get_invoice(db, invoice_id)
    assert g is not None
    return g


def delete_invoice(db: Session, invoice_id: str) -> bool:
    inv = db.get(Invoice, invoice_id)
    if not inv:
        return False
    db.delete(inv)
    db.commit()
    cache_delete(_LIST_KEY)
    return True
