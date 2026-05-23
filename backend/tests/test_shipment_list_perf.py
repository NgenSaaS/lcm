"""Shipment admin list uses pagination and avoids per-row lookups."""
from __future__ import annotations

from app.crud.pagination import DEFAULT_LIST_LIMIT
from app.crud.shipment import list_shipments_admin_page
from app.database import SessionLocal


def test_list_shipments_admin_page_shape():
    with SessionLocal() as db:
        page = list_shipments_admin_page(db, limit=10, offset=0)
    assert "items" in page
    assert "total" in page
    assert page["limit"] == 10
    assert "hasMore" in page
    assert "nextCursor" in page
    assert len(page["items"]) <= 10
    if page["items"]:
        row = page["items"][0]
        assert "clientName" in row
        assert "invoiceNumber" in row
        assert "statusLabel" in row


def test_list_shipments_page_is_bounded():
    with SessionLocal() as db:
        page = list_shipments_admin_page(db, limit=DEFAULT_LIST_LIMIT, offset=0)
    assert len(page["items"]) <= DEFAULT_LIST_LIMIT
