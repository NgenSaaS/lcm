"""Demo data removal must clear all rows tied to bulk demo clients (not only bulk_* ids)."""
from __future__ import annotations

import app.demo_seed as demo_seed_module
import pytest
from sqlalchemy import func, select

from app.database import SessionLocal
from app.demo_seed import BULK_CLI_PREFIX, remove_demo_data, seed_demo_data
from app.models import Client, Quotation


@pytest.fixture(autouse=True)
def _small_bulk_demo(monkeypatch):
    """Keep seed/delete tests fast (default DEMO_BULK_COUNT is 1000)."""
    monkeypatch.setattr(demo_seed_module, "BULK_COUNT", 5)


def test_remove_demo_data_deletes_quotations_by_bulk_client_id(client, auth_headers):
    with SessionLocal() as db:
        seed_demo_data(db, replace=True)
        bulk_client_id = f"{BULK_CLI_PREFIX}003"
        assert db.get(Client, bulk_client_id) is not None
        # Simulate a user-created quotation (non-bulk_q id) linked to a bulk demo client.
        db.add(
            Quotation(
                id="user_q_on_bulk_client",
                client_id=bulk_client_id,
                status_code="Draft",
                discount=0,
            )
        )
        db.commit()

    with SessionLocal() as db:
        out = remove_demo_data(db)
        assert out["ok"] is True
        assert out["installed"] is False
        assert db.get(Quotation, "user_q_on_bulk_client") is None
        assert db.get(Client, bulk_client_id) is None
        bulk_remaining = db.scalar(
            select(func.count()).select_from(Client).where(Client.id.like(f"{BULK_CLI_PREFIX}%"))
        )
    assert bulk_remaining == 0


def test_delete_admin_demo_data_endpoint(client, auth_headers):
    with SessionLocal() as db:
        seed_demo_data(db, replace=True)

    r = client.delete("/api/admin/demo-data", headers=auth_headers)
    assert r.status_code == 200, r.text
    assert r.json()["ok"] is True

    with SessionLocal() as db:
        bulk_remaining = db.scalar(
            select(func.count()).select_from(Client).where(Client.id.like(f"{BULK_CLI_PREFIX}%"))
        )
    assert bulk_remaining == 0
