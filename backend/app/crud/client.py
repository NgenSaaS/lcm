"""Client CRUD — reads from ``v_clients``, writes to ``clients``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList, clamp_limit, clamp_offset
from app.models import Client
from app.redis_cache import cache_delete, cache_get, cache_set
from app.schemas.client import ClientWrite

from app.crud.ids import new_id
from app.services.client_portal_user import (
    delete_portal_user_for_client,
    ensure_portal_user_for_client,
    sync_portal_user_for_client,
)

_LIST_KEY = "crm:clients:list"


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def count_clients(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(Client)) or 0)


def list_clients_page(db: Session, *, limit: int, offset: int) -> PaginatedList:
    limit = clamp_limit(limit)
    offset = clamp_offset(offset)
    total = count_clients(db)
    rows = db.execute(
        text(
            "SELECT id, data FROM v_clients ORDER BY created_at DESC LIMIT :limit OFFSET :offset"
        ),
        {"limit": limit, "offset": offset},
    ).mappings()
    items = [_view_row_to_api(r["id"], r["data"]) for r in rows]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def list_clients(db: Session) -> list[dict[str, Any]]:
    """First page only (legacy callers). Prefer ``list_clients_page`` at scale."""
    return list_clients_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def stage_client(db: Session, p: ClientWrite) -> str:
    """Insert client row without commit (batch demo seed). Skips portal user provisioning."""
    cid = (p.id or "").strip() or new_id()
    row = Client(id=cid)
    _apply_write(row, p)
    db.add(row)
    return cid


def get_client(db: Session, client_id: str) -> dict[str, Any] | None:
    row = db.execute(
        text("SELECT id, data FROM v_clients WHERE id = :id"),
        {"id": client_id},
    ).mappings().first()
    if not row:
        return None
    return _view_row_to_api(row["id"], row["data"])


def _apply_write(row: Client, p: ClientWrite) -> None:
    row.client_name = p.client_name
    row.company_name = p.company_name
    row.logo_url = p.logo_url
    row.logo_alt = p.logo_alt
    row.email = str(p.email)
    row.phone = p.phone
    row.alternate_phone = p.alternate_phone
    row.address = p.address
    row.city = p.city
    row.state = p.state
    row.country_code = p.country
    row.gst_tax_id = p.gst_tax_id
    row.industry = p.industry
    row.contact_person_name = p.contact_person_name
    row.contact_person_role = p.contact_person_role
    row.contact_person_email = p.contact_person_email
    row.notes = p.notes
    row.status = p.status
    now = datetime.now(timezone.utc)
    row.updated_at = now
    if row.created_at is None:  # type: ignore[comparison-overlap]
        row.created_at = now


def create_client(db: Session, p: ClientWrite) -> dict[str, Any]:
    cid = (p.id or "").strip() or new_id()
    row = Client(id=cid)
    _apply_write(row, p)
    db.add(row)
    try:
        ensure_portal_user_for_client(db, cid, str(p.email), p.client_name)
        db.commit()
    except ValueError as e:
        db.rollback()
        raise ValueError(str(e)) from e
    db.refresh(row)
    cache_delete(_LIST_KEY)
    g = get_client(db, cid)
    assert g is not None
    return g


def replace_client(db: Session, client_id: str, p: ClientWrite) -> dict[str, Any] | None:
    row = db.get(Client, client_id)
    if not row:
        return None
    _apply_write(row, p)
    try:
        sync_portal_user_for_client(db, client_id, str(p.email), p.client_name)
        db.commit()
    except ValueError as e:
        db.rollback()
        raise ValueError(str(e)) from e
    db.refresh(row)
    cache_delete(_LIST_KEY)
    g = get_client(db, client_id)
    assert g is not None
    return g


def delete_client(db: Session, client_id: str) -> bool:
    row = db.get(Client, client_id)
    if not row:
        return False
    delete_portal_user_for_client(db, client_id)
    db.delete(row)
    db.commit()
    cache_delete(_LIST_KEY)
    return True
