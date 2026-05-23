"""Large-scale list helpers: keyset cursor, offset cap, cached counts."""
from __future__ import annotations

import pytest

from app.crud.list_query import (
    MAX_LIST_OFFSET,
    decode_cursor,
    encode_cursor,
    list_view_page,
)
from app.crud import client as client_crud
from app.crud.pagination import DEFAULT_LIST_LIMIT
from app.database import SessionLocal
from datetime import datetime, timezone


def test_encode_decode_cursor_roundtrip():
    ts = datetime(2024, 6, 1, 12, 0, 0, tzinfo=timezone.utc)
    cur = encode_cursor(ts, "cli_abc")
    ts2, rid = decode_cursor(cur)
    assert rid == "cli_abc"
    assert ts2.astimezone(timezone.utc) == ts.astimezone(timezone.utc)


def test_list_clients_page_has_cursor_fields():
    with SessionLocal() as db:
        page = client_crud.list_clients_page(db, limit=5, offset=0)
    assert "hasMore" in page
    assert "nextCursor" in page
    assert page["limit"] == 5


def test_list_clients_keyset_no_duplicate_on_second_page():
    with SessionLocal() as db:
        first = client_crud.list_clients_page(db, limit=3, offset=0)
        if not first.get("nextCursor"):
            pytest.skip("fewer than 4 clients in DB")
        second = client_crud.list_clients_page(db, limit=3, cursor=first["nextCursor"])
    ids1 = {r["id"] for r in first["items"]}
    ids2 = {r["id"] for r in second["items"]}
    assert ids1.isdisjoint(ids2)


def test_offset_beyond_max_raises():
    with SessionLocal() as db:
        with pytest.raises(ValueError, match=str(MAX_LIST_OFFSET)):
            client_crud.list_clients_page(db, limit=10, offset=MAX_LIST_OFFSET + 1)


def test_list_view_page_bounded():
    with SessionLocal() as db:
        page = list_view_page(
            db,
            view_name="v_clients",
            count_cache_key="crm:clients:count",
            page_cache_prefix="crm:clients:page:",
            count_fn=client_crud.count_clients,
            row_to_api=lambda rid, data: {"id": rid, **(data or {})},
            limit=DEFAULT_LIST_LIMIT,
            offset=0,
        )
    assert len(page["items"]) <= DEFAULT_LIST_LIMIT
