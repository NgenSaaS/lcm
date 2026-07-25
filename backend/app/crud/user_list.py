"""Paginated user list with cached counts and optional keyset cursor."""
from __future__ import annotations

import base64
import json
from collections.abc import Callable
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.list_query import MAX_LIST_OFFSET, cached_count, invalidate_list_cache, tenant_list_keys
from app.crud.pagination import PaginatedList, clamp_limit, clamp_offset
from app.models import User
from app.redis_cache import cache_get, cache_set
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter

UserCategory = Literal["app", "client", "all"]


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _count_key(category: UserCategory) -> str:
    return tenant_list_keys(f"users:{category}")[0]


def _page_prefix(category: UserCategory) -> str:
    return tenant_list_keys(f"users:{category}")[1]


def _category_filter(category: UserCategory):
    if category == "app":
        return User.role != "client_portal"
    if category == "client":
        return User.role == "client_portal"
    return None


def count_users(db: Session, category: UserCategory = "all") -> int:
    q = with_tenant_filter(select(func.count()).select_from(User), User, _tid())
    filt = _category_filter(category)
    if filt is not None:
        q = q.where(filt)
    return int(db.scalar(q) or 0)


def encode_user_cursor(email: str, user_id: str) -> str:
    raw = json.dumps({"e": email, "i": user_id}, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_user_cursor(cursor: str) -> tuple[str, str]:
    pad = "=" * (-len(cursor) % 4)
    raw = base64.urlsafe_b64decode((cursor + pad).encode("ascii"))
    data = json.loads(raw.decode("utf-8"))
    return str(data["e"]), str(data["i"])


def list_users_page(
    db: Session,
    *,
    category: UserCategory = "all",
    limit: int | None = None,
    offset: int = 0,
    cursor: str | None = None,
    row_to_api: Callable[[User], dict[str, Any]],
) -> PaginatedList:
    limit = clamp_limit(limit)
    count_key = _count_key(category)
    page_prefix = _page_prefix(category)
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

    total = cached_count(db, count_key, lambda d, cat=category: count_users(d, cat))
    filt = _category_filter(category)
    q = with_tenant_filter(select(User), User, _tid())
    if filt is not None:
        q = q.where(filt)
    if cursor:
        email_c, id_c = decode_user_cursor(cursor)
        q = q.where((User.email, User.id) > (email_c, id_c))
        q = q.order_by(User.email.asc(), User.id.asc()).limit(limit + 1)
    else:
        q = q.order_by(User.email.asc(), User.id.asc()).limit(limit + 1).offset(clamp_offset(offset))

    rows = list(db.scalars(q).all())
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    items = [row_to_api(r) for r in rows]
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_user_cursor(last.email, last.id)

    out: PaginatedList = {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": 0 if cursor else clamp_offset(offset),
        "hasMore": has_more,
        "nextCursor": next_cursor,
    }
    ttl = get_settings().list_page_cache_ttl_seconds
    cache_set(page_key, out, ttl=ttl)
    return out


def invalidate_user_list_caches() -> None:
    for cat in ("app", "client", "all"):
        invalidate_list_cache(_count_key(cat), _page_prefix(cat))
