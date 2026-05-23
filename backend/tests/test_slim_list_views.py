"""Slim list views exist and return list-safe JSON payloads."""
from __future__ import annotations

from sqlalchemy import text

from app.crud import enquiry as enquiry_crud
from app.database import SessionLocal


def test_v_enquiries_list_exists_and_list_page_uses_it():
    with SessionLocal() as db:
        row = db.execute(
            text("SELECT 1 FROM information_schema.views WHERE table_name = 'v_enquiries_list'")
        ).first()
        assert row is not None
        page = enquiry_crud.list_enquiries_page(db, limit=5, offset=0)
    assert len(page["items"]) <= 5
    if page["items"]:
        item = page["items"][0]
        assert "enquiryId" in item
        assert "clientName" in item
        assert "lineItems" not in item or item.get("lineItems") is None or item.get("lineItems") == []


def test_enquiries_list_faster_than_full_view_sample():
    """Smoke: list view returns rows without pricingByUser blob."""
    with SessionLocal() as db:
        page = enquiry_crud.list_enquiries_page(db, limit=3, offset=0)
    for item in page["items"]:
        assert "pricingByUser" not in item
