"""Client CRUD — reads from ``v_clients``, writes to ``clients``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.crud.list_query import invalidate_list_cache, list_view_page, tenant_list_keys
from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList
from app.models import Client
from app.schemas.client import ClientWrite
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter

from app.crud.ids import new_id
from app.services.client_portal_user import (
    delete_portal_user_for_client,
    ensure_portal_user_for_client,
    refresh_portal_user_auth_cache,
    sync_portal_user_for_client,
)


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _list_keys() -> tuple[str, str]:
    return tenant_list_keys("clients")


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def _owned_client(db: Session, client_id: str) -> Client | None:
    row = db.get(Client, client_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def count_clients(db: Session) -> int:
    q = with_tenant_filter(select(func.count()).select_from(Client), Client, _tid())
    return int(db.scalar(q) or 0)


def list_clients_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
    cursor: str | None = None,
) -> PaginatedList:
    count_key, page_prefix = _list_keys()
    return list_view_page(
        db,
        view_name="v_clients",
        count_cache_key=count_key,
        page_cache_prefix=page_prefix,
        count_fn=count_clients,
        row_to_api=_view_row_to_api,
        limit=limit,
        offset=offset,
        cursor=cursor,
        tenant_table="clients",
    )


def list_clients(db: Session) -> list[dict[str, Any]]:
    """First page only (legacy callers). Prefer ``list_clients_page`` at scale."""
    return list_clients_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def stage_client(db: Session, p: ClientWrite) -> str:
    """Insert client row without commit (batch demo seed). Skips portal user provisioning."""
    cid = (p.id or "").strip() or new_id()
    row = Client(id=cid, tenant_id=_tid())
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
    owned = _owned_client(db, client_id)
    if not owned:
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
    row.iec_code = p.iec_code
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
    row = Client(id=cid, tenant_id=_tid())
    _apply_write(row, p)
    db.add(row)
    initial_plain: str | None = None
    try:
        _, initial_plain = ensure_portal_user_for_client(
            db, cid, str(p.email), p.client_name
        )
        db.commit()
    except ValueError as e:
        db.rollback()
        raise ValueError(str(e)) from e
    db.refresh(row)
    refresh_portal_user_auth_cache(db, cid)
    invalidate_list_cache(*_list_keys())
    g = get_client(db, cid)
    assert g is not None
    if initial_plain:
        g["portalInitialPassword"] = initial_plain
    return g


def replace_client(db: Session, client_id: str, p: ClientWrite) -> dict[str, Any] | None:
    row = _owned_client(db, client_id)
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
    refresh_portal_user_auth_cache(db, client_id)
    invalidate_list_cache(*_list_keys())
    g = get_client(db, client_id)
    assert g is not None
    return g


def delete_client(db: Session, client_id: str) -> bool:
    row = _owned_client(db, client_id)
    if not row:
        return False
    delete_portal_user_for_client(db, client_id)
    db.delete(row)
    db.commit()
    invalidate_list_cache(*_list_keys())
    return True
