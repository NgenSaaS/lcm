"""Accounting sync foundation — fake adapter + outbox + Tally XML."""
from __future__ import annotations

import pytest
from sqlalchemy.orm import selectinload
from sqlalchemy import select

from app.models.accounting_sync import AccountingSyncOutbox
from app.models.client import Client
from app.models.invoice import Invoice, InvoiceItem
from app.services import accounting_sync as acct
from app.services.accounting_providers.tally_prime import build_sales_voucher_xml
from app.tenant_context import DEFAULT_TENANT_ID, set_tenant_context


@pytest.fixture
def tenant_ctx(db_session):
    set_tenant_context(tenant_id=DEFAULT_TENANT_ID)
    yield DEFAULT_TENANT_ID


def _seed_invoice(db, tenant_id: str) -> Invoice:
    for oid in ("inv_acct_test", "cli_acct_test"):
        # cleanup prior
        pass
    existing_c = db.get(Client, "cli_acct_test")
    if existing_c:
        db.delete(existing_c)
        db.flush()
    existing = db.get(Invoice, "inv_acct_test")
    if existing:
        db.delete(existing)
        db.flush()
    client = Client(
        id="cli_acct_test",
        tenant_id=tenant_id,
        client_name="Acct Test Co",
        company_name="Acct Test Co",
        email="acct@example.com",
        phone="111",
        gst_tax_id="27AAAAA0000A1Z5",
    )
    db.add(client)
    inv = Invoice(
        id="inv_acct_test",
        tenant_id=tenant_id,
        invoice_id="INV-ACCT-1",
        client_id=client.id,
        total_amount=1100.0,
        paid_amount=0.0,
        due_amount=1100.0,
        currency_code="INR",
        payment_status_code="Unpaid",
    )
    db.add(inv)
    db.add(
        InvoiceItem(
            id="invitem_acct_1",
            invoice_id=inv.id,
            tenant_id=tenant_id,
            name="Freight",
            quantity=1,
            price=1000.0,
            tax_percent=10.0,
        )
    )
    db.flush()
    return inv


def test_fake_adapter_processes_invoice(db_session, tenant_ctx, monkeypatch):
    inv = _seed_invoice(db_session, tenant_ctx)
    inv = db_session.scalars(
        select(Invoice).options(selectinload(Invoice.items)).where(Invoice.id == inv.id)
    ).one()

    acct.update_settings(
        db_session,
        provider="fake",
        enabled=True,
        sync_mode="manual",
        account_mappings={"salesAccount": "Sales"},
    )
    pushed = []

    def _lpush(key, value):
        pushed.append((key, value))
        return 1

    class _R:
        def lpush(self, k, v):
            return _lpush(k, v)

    monkeypatch.setattr(acct, "get_redis", lambda: _R())
    job = acct.maybe_enqueue_invoice(db_session, inv, trigger="manual")
    db_session.commit()
    assert job is not None
    assert job.status == "pending"
    assert pushed and pushed[0][0] == acct.QUEUE_KEY

    acct.process_outbox_job(db_session, job.id)
    db_session.refresh(job)
    assert job.status == "delivered"
    assert job.remote_id
    remote = acct.get_remote_id(db_session, tenant_ctx, "fake", "invoice", inv.id)
    assert remote is not None
    assert remote.remote_id == job.remote_id


def test_on_paid_mode_skips_issued(db_session, tenant_ctx, monkeypatch):
    inv = _seed_invoice(db_session, tenant_ctx)
    acct.update_settings(db_session, provider="fake", enabled=True, sync_mode="on_paid")
    monkeypatch.setattr(acct, "get_redis", lambda: type("R", (), {"lpush": staticmethod(lambda *a: 1)})())
    assert acct.maybe_enqueue_invoice(db_session, inv, trigger="issued") is None
    job = acct.maybe_enqueue_invoice(db_session, inv, trigger="paid")
    assert job is not None
    assert job.event == "payment.create"


def test_tally_xml_contains_voucher(db_session, tenant_ctx):
    inv = _seed_invoice(db_session, tenant_ctx)
    inv = db_session.scalars(
        select(Invoice).options(selectinload(Invoice.items)).where(Invoice.id == inv.id)
    ).one()
    payload = acct.invoice_payload(db_session, inv)
    xml = build_sales_voucher_xml(payload, mappings={"salesAccount": "Sales Account"})
    assert "VOUCHER" in xml
    assert "INV-ACCT-1" in xml
    assert "Acct Test Co" in xml
    assert "Sales Account" in xml


def test_idempotent_enqueue(db_session, tenant_ctx, monkeypatch):
    inv = _seed_invoice(db_session, tenant_ctx)
    acct.update_settings(db_session, provider="fake", enabled=True, sync_mode="manual")
    monkeypatch.setattr(acct, "get_redis", lambda: type("R", (), {"lpush": staticmethod(lambda *a: 1)})())
    j1 = acct.maybe_enqueue_invoice(db_session, inv, trigger="manual")
    j2 = acct.maybe_enqueue_invoice(db_session, inv, trigger="manual")
    assert j1.id == j2.id
    n = len(
        db_session.scalars(
            select(AccountingSyncOutbox).where(AccountingSyncOutbox.entity_id == inv.id)
        ).all()
    )
    assert n == 1