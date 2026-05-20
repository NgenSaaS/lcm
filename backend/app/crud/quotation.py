"""Quotation CRUD — reads from ``v_quotations``, writes to ``quotations`` + ``quotation_items``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList, clamp_limit, clamp_offset
from app.models import Quotation, QuotationItem
from app.redis_cache import cache_delete, cache_get, cache_set
from app.schemas.quotation import QuotationItemWrite, QuotationWrite

from app.crud.ids import new_id

_LIST_KEY = "crm:quotations:list"


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def count_quotations(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(Quotation)) or 0)


def list_quotations_page(db: Session, *, limit: int, offset: int) -> PaginatedList:
    limit = clamp_limit(limit)
    offset = clamp_offset(offset)
    total = count_quotations(db)
    rows = db.execute(
        text(
            "SELECT id, data FROM v_quotations ORDER BY created_at DESC LIMIT :limit OFFSET :offset"
        ),
        {"limit": limit, "offset": offset},
    ).mappings()
    items = [_view_row_to_api(r["id"], r["data"]) for r in rows]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def list_quotations(db: Session) -> list[dict[str, Any]]:
    return list_quotations_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def get_quotation(db: Session, quotation_id: str) -> dict[str, Any] | None:
    row = db.execute(
        text("SELECT id, data FROM v_quotations WHERE id = :id"),
        {"id": quotation_id},
    ).mappings().first()
    if not row:
        return None
    return _view_row_to_api(row["id"], row["data"])


def _n(v: str | None) -> str | None:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    return v


def _parse_ts(v: Any) -> datetime | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return None
        if s.endswith("Z") and "T" in s:
            s = s.replace("Z", "+00:00", 1)
        try:
            return datetime.fromisoformat(s)
        except Exception:
            return None
    return None


def _apply_parent(q: Quotation, p: QuotationWrite) -> None:
    q.quote_id = _n(p.quote_id)
    q.client_id = _n(p.client_id)
    q.enquiry_id = _n(p.enquiry_id)
    q.status_code = _n(p.status)
    q.currency_code = _n(p.currency)
    q.discount = p.discount
    q.subtotal = p.subtotal
    q.tax_total = p.tax_total
    q.total = p.total
    q.final_amount = p.final_amount
    q.client_response_token = _n(p.client_response_token)
    q.client_responded_at = _parse_ts(p.client_responded_at)
    q.client_response_action = _n(p.client_response_action)
    now = datetime.now(timezone.utc)
    q.updated_at = now
    if q.created_at is None:  # type: ignore[comparison-overlap]
        q.created_at = now


def _replace_items(db: Session, quotation_id: str, items: list[Any]) -> None:
    db.execute(delete(QuotationItem).where(QuotationItem.quotation_id == quotation_id))
    for i, it in enumerate(items or []):
        if isinstance(it, QuotationItemWrite):
            iw = it
        else:
            iw = QuotationItemWrite.model_validate(it)
        iid = _n(iw.id) or new_id()
        db.add(
            QuotationItem(
                id=iid,
                quotation_id=quotation_id,
                position=i,
                name=iw.name,
                quantity=iw.quantity,
                price=iw.price,
                tax_percent=iw.tax_percent,
            )
        )


def stage_quotation(db: Session, p: QuotationWrite) -> str:
    qid = (p.id or "").strip() or new_id()
    q = Quotation(id=qid)
    _apply_parent(q, p)
    db.add(q)
    _replace_items(db, qid, p.items)
    return qid


def create_quotation(db: Session, p: QuotationWrite) -> dict[str, Any]:
    qid = (p.id or "").strip() or new_id()
    q = Quotation(id=qid)
    _apply_parent(q, p)
    db.add(q)
    _replace_items(db, qid, p.items)
    db.commit()
    db.refresh(q)
    cache_delete(_LIST_KEY)
    g = get_quotation(db, qid)
    assert g is not None
    return g


def replace_quotation(db: Session, quotation_id: str, p: QuotationWrite) -> dict[str, Any] | None:
    q = db.get(Quotation, quotation_id)
    if not q:
        return None
    _apply_parent(q, p)
    _replace_items(db, quotation_id, p.items)
    db.commit()
    db.refresh(q)
    cache_delete(_LIST_KEY)
    g = get_quotation(db, quotation_id)
    assert g is not None
    return g


def delete_quotation(db: Session, quotation_id: str) -> bool:
    q = db.get(Quotation, quotation_id)
    if not q:
        return False
    db.delete(q)
    db.commit()
    cache_delete(_LIST_KEY)
    return True
