"""Quotation CRUD — reads from ``v_quotations``, writes to ``quotations`` + ``quotation_items``."""
from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.crud.list_query import invalidate_list_cache, list_view_page, tenant_list_keys
from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList, clamp_limit
from app.models import Quotation, QuotationItem
from app.schemas.quotation import QuotationItemWrite, QuotationWrite
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter

from app.crud.ids import new_id


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _list_keys() -> tuple[str, str]:
    return tenant_list_keys("quotations")


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def _owned_quotation(db: Session, quotation_id: str) -> Quotation | None:
    row = db.get(Quotation, quotation_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def count_quotations(db: Session) -> int:
    q = with_tenant_filter(select(func.count()).select_from(Quotation), Quotation, _tid())
    return int(db.scalar(q) or 0)


def list_quotations_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
    cursor: str | None = None,
    client_id: str | None = None,
) -> PaginatedList:
    if client_id:
        return _list_quotations_for_client_page(db, client_id=client_id, limit=limit)
    count_key, page_prefix = _list_keys()
    return list_view_page(
        db,
        view_name="v_quotations_list",
        count_cache_key=count_key,
        page_cache_prefix=page_prefix,
        count_fn=count_quotations,
        row_to_api=_view_row_to_api,
        limit=limit,
        offset=offset,
        cursor=cursor,
        tenant_table="quotations",
    )


def _list_quotations_for_client_page(
    db: Session, *, client_id: str, limit: int
) -> PaginatedList:
    limit = clamp_limit(limit)
    params: dict[str, Any] = {"client_id": client_id, "limit": limit + 1, "tid": _tid()}
    rows = list(
        db.execute(
            text(
                """
                SELECT v.id, v.data, v.created_at
                FROM v_quotations_list v
                INNER JOIN quotations q ON q.id = v.id
                WHERE q.client_id = :client_id AND q.tenant_id = :tid
                ORDER BY v.created_at DESC, v.id DESC
                LIMIT :limit
                """
            ),
            params,
        ).mappings()
    )
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    items = [_view_row_to_api(str(r["id"]), r["data"]) for r in rows]
    n = len(items)
    return {
        "items": items,
        "total": n,
        "limit": limit,
        "offset": 0,
        "hasMore": has_more,
        "nextCursor": None,
    }


def list_quotations(db: Session) -> list[dict[str, Any]]:
    return list_quotations_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def get_quotation(db: Session, quotation_id: str) -> dict[str, Any] | None:
    if not _owned_quotation(db, quotation_id):
        return None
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


def _new_response_token() -> str:
    return secrets.token_urlsafe(32)


def _apply_parent(q: Quotation, p: QuotationWrite, *, is_new: bool = False) -> None:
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
    # Client-supplied tokens are ignored — server generates/preserves opaque tokens
    if is_new or not (q.client_response_token or "").strip():
        q.client_response_token = _new_response_token()
    q.client_responded_at = _parse_ts(p.client_responded_at)
    q.client_response_action = _n(p.client_response_action)
    now = datetime.now(timezone.utc)
    q.updated_at = now
    if q.created_at is None:  # type: ignore[comparison-overlap]
        q.created_at = now


def _replace_items(db: Session, quotation_id: str, items: list[Any], *, tenant_id: str) -> None:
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
                tenant_id=tenant_id,
                quotation_id=quotation_id,
                position=i,
                name=iw.name,
                quantity=iw.quantity,
                price=iw.price,
                tax_percent=iw.tax_percent,
            )
        )


def stage_quotation(db: Session, p: QuotationWrite) -> str:
    tid = _tid()
    qid = (p.id or "").strip() or new_id()
    q = Quotation(id=qid, tenant_id=tid)
    _apply_parent(q, p, is_new=True)
    db.add(q)
    _replace_items(db, qid, p.items, tenant_id=tid)
    return qid


def create_quotation(db: Session, p: QuotationWrite) -> dict[str, Any]:
    tid = _tid()
    qid = (p.id or "").strip() or new_id()
    q = Quotation(id=qid, tenant_id=tid)
    _apply_parent(q, p, is_new=True)
    db.add(q)
    _replace_items(db, qid, p.items, tenant_id=tid)
    db.commit()
    db.refresh(q)
    invalidate_list_cache(*_list_keys())
    g = get_quotation(db, qid)
    assert g is not None
    return g


def replace_quotation(db: Session, quotation_id: str, p: QuotationWrite) -> dict[str, Any] | None:
    q = _owned_quotation(db, quotation_id)
    if not q:
        return None
    _apply_parent(q, p, is_new=False)
    _replace_items(db, quotation_id, p.items, tenant_id=q.tenant_id)
    db.commit()
    db.refresh(q)
    invalidate_list_cache(*_list_keys())
    g = get_quotation(db, quotation_id)
    assert g is not None
    return g


def delete_quotation(db: Session, quotation_id: str) -> bool:
    q = _owned_quotation(db, quotation_id)
    if not q:
        return False
    db.delete(q)
    db.commit()
    invalidate_list_cache(*_list_keys())
    return True
