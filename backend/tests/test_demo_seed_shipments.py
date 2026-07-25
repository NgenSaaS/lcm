"""Demo seed must create shipment tracking rows for demo invoices."""
from __future__ import annotations

import pytest
from sqlalchemy import func, or_, select

import app.demo_seed as demo_seed_module
from app.database import SessionLocal
from app.demo_seed import (
    BULK_INV_PREFIX,
    SAMPLE_INV_IDS,
    _ensure_demo_shipments_for_invoices,
    seed_demo_data,
)
from app.models import Invoice, Shipment


@pytest.fixture(autouse=True)
def _small_bulk_demo(monkeypatch):
    """Keep seed tests fast (default DEMO_BULK_COUNT is 1000)."""
    monkeypatch.setattr(demo_seed_module, "BULK_COUNT", 5)


def test_ensure_demo_shipments_creates_rows_for_sample_invoices(client, auth_headers):
    with SessionLocal() as db:
        out = seed_demo_data(db, replace=True)
        assert out["ok"] is True
        assert out.get("shipmentsEnsured", 0) > 0

    with SessionLocal() as db:
        demo_inv_count = db.scalar(
            select(func.count())
            .select_from(Invoice)
            .where(
                or_(
                    Invoice.id.in_(SAMPLE_INV_IDS),
                    Invoice.id.like(f"{BULK_INV_PREFIX}%"),
                )
            )
        )
        ship_count = db.scalar(select(func.count()).select_from(Shipment))
    assert ship_count == demo_inv_count
    assert ship_count >= len(SAMPLE_INV_IDS)


def test_ensure_demo_shipments_backfill_is_idempotent(client, auth_headers):
    with SessionLocal() as db:
        seed_demo_data(db, replace=True)
    with SessionLocal() as db:
        first = _ensure_demo_shipments_for_invoices(db)
        db.commit()
        second = _ensure_demo_shipments_for_invoices(db)
        db.commit()
    assert first == 0
    assert second == 0
