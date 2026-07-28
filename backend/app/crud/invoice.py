"""Invoice CRUD — reads from ``v_invoices``, writes to ``invoices`` + ``invoice_items``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.crud.list_query import invalidate_list_cache, list_view_page, tenant_list_keys
from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList
from app.models import Invoice, InvoiceItem
from app.services.shipment_lifecycle import ensure_shipment_for_invoice
from app.schemas.invoice import InvoiceItemWrite, InvoiceWrite
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter

from app.crud.ids import new_id


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _list_keys() -> tuple[str, str]:
    return tenant_list_keys("invoices")


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def _owned_invoice(db: Session, invoice_id: str) -> Invoice | None:
    row = db.get(Invoice, invoice_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def count_invoices(db: Session) -> int:
    q = with_tenant_filter(select(func.count()).select_from(Invoice), Invoice, _tid())
    return int(db.scalar(q) or 0)


def list_invoices_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
    cursor: str | None = None,
) -> PaginatedList:
    count_key, page_prefix = _list_keys()
    return list_view_page(
        db,
        view_name="v_invoices_list",
        count_cache_key=count_key,
        page_cache_prefix=page_prefix,
        count_fn=count_invoices,
        row_to_api=_view_row_to_api,
        limit=limit,
        offset=offset,
        cursor=cursor,
        tenant_table="invoices",
    )


def list_invoices(db: Session) -> list[dict[str, Any]]:
    """First page only (legacy callers). Prefer ``list_invoices_page`` at scale."""
    return list_invoices_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def get_invoice(db: Session, invoice_id: str) -> dict[str, Any] | None:
    if not _owned_invoice(db, invoice_id):
        return None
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


def _replace_items(db: Session, invoice_id: str, items: list[Any], *, tenant_id: str) -> None:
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
                tenant_id=tenant_id,
                invoice_id=invoice_id,
                position=i,
                name=iw.name,
                quantity=iw.quantity,
                price=iw.price,
                tax_percent=iw.tax_percent,
            )
        )


def stage_invoice(db: Session, p: InvoiceWrite, *, ensure_shipment: bool = True) -> str:
    tid = _tid()
    iid = (p.id or "").strip() or new_id()
    inv = Invoice(id=iid, tenant_id=tid)
    _apply_parent(inv, p)
    db.add(inv)
    _replace_items(db, iid, p.items, tenant_id=tid)
    if ensure_shipment:
        db.flush()
        ensure_shipment_for_invoice(db, inv)
    return iid


def create_invoice(db: Session, p: InvoiceWrite) -> dict[str, Any]:
    tid = _tid()
    iid = (p.id or "").strip() or new_id()
    inv = Invoice(id=iid, tenant_id=tid)
    _apply_parent(inv, p)
    db.add(inv)
    _replace_items(db, iid, p.items, tenant_id=tid)
    db.flush()
    ensure_shipment_for_invoice(db, inv)
    try:
        from app.services import accounting_sync as acct

        acct.maybe_enqueue_invoice(db, inv, trigger="issued")
    except Exception:
        pass
    db.commit()
    db.refresh(inv)
    invalidate_list_cache(*_list_keys())
    g = get_invoice(db, iid)
    assert g is not None
    return g


def replace_invoice(db: Session, invoice_id: str, p: InvoiceWrite) -> dict[str, Any] | None:
    inv = _owned_invoice(db, invoice_id)
    if not inv:
        return None
    try:
        from app.services import accounting_sync as acct

        settings = acct.get_settings_row(db)
        if (
            settings.enabled
            and getattr(settings, "block_synced_edits", True)
            and acct.invoice_is_synced(db, invoice_id)
        ):
            raise HTTPException(
                status_code=409,
                detail="Invoice already synced to books — void/reissue instead of edit (amendment policy)",
            )
    except HTTPException:
        raise
    except Exception:
        pass
    _apply_parent(inv, p)
    _replace_items(db, invoice_id, p.items, tenant_id=inv.tenant_id)
    db.flush()
    ensure_shipment_for_invoice(db, inv)
    db.commit()
    db.refresh(inv)
    invalidate_list_cache(*_list_keys())
    g = get_invoice(db, invoice_id)
    assert g is not None
    return g


def delete_invoice(db: Session, invoice_id: str) -> bool:
    inv = _owned_invoice(db, invoice_id)
    if not inv:
        return False
    db.delete(inv)
    db.commit()
    invalidate_list_cache(*_list_keys())
    return True
