"""
High-scale list reads: cached counts, optional keyset cursor, short-lived page cache.

Avoids OFFSET scans on deep pages (100k+ rows) and repeated COUNT(*) under load.
"""
from __future__ import annotations

import base64
import json
from collections.abc import Callable
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.pagination import (
    DEFAULT_LIST_LIMIT,
    MAX_LIST_LIMIT,
    PaginatedList,
    clamp_limit,
    clamp_offset,
)
from app.redis_cache import cache_delete, cache_get, cache_invalidate_prefix, cache_set

# OFFSET pagination is OK for shallow pages; deep scans use ``cursor``.
MAX_LIST_OFFSET = 10_000


def invalidate_list_cache(count_key: str, page_prefix: str) -> None:
    cache_delete(count_key)
    cache_invalidate_prefix(page_prefix)


def _count_cache_ttl() -> int:
    return get_settings().list_count_cache_ttl_seconds


def _page_cache_ttl() -> int:
    return get_settings().list_page_cache_ttl_seconds


def cached_count(db: Session, cache_key: str, count_fn: Callable[[Session], int]) -> int:
    hit = cache_get(cache_key)
    if hit is not None:
        if isinstance(hit, dict):
            return int(hit.get("total", 0))
        return int(hit)
    total = count_fn(db)
    cache_set(cache_key, {"total": total}, ttl=_count_cache_ttl())
    return total


def encode_cursor(created_at: datetime, row_id: str) -> str:
    payload = {
        "t": created_at.astimezone().isoformat(),
        "i": row_id,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, str]:
    pad = "=" * (-len(cursor) % 4)
    raw = base64.urlsafe_b64decode((cursor + pad).encode("ascii"))
    data = json.loads(raw.decode("utf-8"))
    ts = datetime.fromisoformat(str(data["t"]))
    return ts, str(data["i"])


def list_view_page(
    db: Session,
    *,
    view_name: str,
    count_cache_key: str,
    page_cache_prefix: str,
    count_fn: Callable[[Session], int],
    row_to_api: Callable[[str, Any], dict[str, Any]],
    limit: int | None = None,
    offset: int = 0,
    cursor: str | None = None,
) -> PaginatedList:
    limit = clamp_limit(limit)
    page_key = f"{page_cache_prefix}:l{limit}:"
    if cursor:
        page_key += f"c:{cursor}"
    else:
        off = clamp_offset(offset)
        if off > MAX_LIST_OFFSET:
            raise ValueError(
                f"offset {off} exceeds maximum {MAX_LIST_OFFSET}; use cursor from prior page"
            )
        page_key += f"o:{off}"

    cached_page = cache_get(page_key)
    if cached_page is not None:
        return cached_page

    total = cached_count(db, count_cache_key, count_fn)
    params: dict[str, Any] = {"limit": limit + 1}
    cursor_clause = ""
    if cursor:
        ts, rid = decode_cursor(cursor)
        params["cursor_ts"] = ts
        params["cursor_id"] = rid
        cursor_clause = "WHERE (created_at, id) < (:cursor_ts, :cursor_id)"
    else:
        params["offset"] = clamp_offset(offset)
        cursor_clause = ""

    order_limit = (
        "ORDER BY created_at DESC, id DESC LIMIT :limit"
        if cursor
        else "ORDER BY created_at DESC, id DESC LIMIT :limit OFFSET :offset"
    )
    sql = f"SELECT id, data, created_at FROM {view_name} {cursor_clause} {order_limit}"
    rows = list(db.execute(text(sql), params).mappings())

    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]

    items = [row_to_api(str(r["id"]), r["data"]) for r in rows]
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(last["created_at"], str(last["id"]))

    out: PaginatedList = {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": 0 if cursor else clamp_offset(offset),
        "hasMore": has_more,
        "nextCursor": next_cursor,
    }
    cache_set(page_key, out, ttl=_page_cache_ttl())
    return out


def list_shipments_page(
    db: Session,
    *,
    count_fn: Callable[[Session], int],
    row_builder: Callable[[Any, dict[str, str]], dict[str, Any]],
    status_labels: dict[str, str],
    limit: int | None = None,
    offset: int = 0,
    cursor: str | None = None,
) -> PaginatedList:
    from app.crud.shipment import count_shipments  # noqa: PLC0415

    limit = clamp_limit(limit)
    count_cache_key = "crm:shipments:count"
    page_prefix = "crm:shipments:page:"
    page_key = f"{page_prefix}l{limit}:"
    if cursor:
        page_key += f"c:{cursor}"
    else:
        off = clamp_offset(offset)
        if off > MAX_LIST_OFFSET:
            raise ValueError(
                f"offset {off} exceeds maximum {MAX_LIST_OFFSET}; use cursor from prior page"
            )
        page_key += f"o:{off}"

    hit = cache_get(page_key)
    if hit is not None:
        return hit

    total = cached_count(db, count_cache_key, count_fn or count_shipments)
    params: dict[str, Any] = {"limit": limit + 1}
    if cursor:
        ts, rid = decode_cursor(cursor)
        params["cursor_ts"] = ts
        params["cursor_id"] = rid
        where = "WHERE (s.updated_at, s.id) < (:cursor_ts, :cursor_id)"
        order = "ORDER BY s.updated_at DESC, s.id DESC LIMIT :limit"
    else:
        params["offset"] = clamp_offset(offset)
        where = ""
        order = "ORDER BY s.updated_at DESC, s.id DESC LIMIT :limit OFFSET :offset"

    sql = f"""
        SELECT
            s.id,
            s.tracking_public_id,
            s.client_id,
            s.invoice_id,
            s.status_code,
            s.location_label,
            s.latitude,
            s.longitude,
            s.last_status_at,
            s.updated_at,
            COALESCE(c.company_name, c.client_name) AS client_name,
            i.invoice_id AS invoice_number
        FROM shipments s
        LEFT JOIN clients c ON c.id = s.client_id
        LEFT JOIN invoices i ON i.id = s.invoice_id
        {where}
        {order}
    """
    rows = list(db.execute(text(sql), params).mappings())
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    items = [row_builder(r, status_labels) for r in rows]
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(last["updated_at"], str(last["id"]))

    out: PaginatedList = {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": 0 if cursor else clamp_offset(offset),
        "hasMore": has_more,
        "nextCursor": next_cursor,
    }
    cache_set(page_key, out, ttl=_page_cache_ttl())
    return out
