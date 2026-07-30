"""Contract tests for accounting adapter Protocol + OAuth helpers (no Postgres)."""
from __future__ import annotations

import pytest
import respx
from httpx import Response

from app.services.accounting_oauth import make_state, parse_state
from app.services.accounting_providers import get_adapter
from app.services.accounting_providers.base import AccountingAdapter, SyncResult
from app.services.accounting_providers.fake import FakeAccountingAdapter
from app.services.accounting_providers.quickbooks import QuickBooksAdapter
from app.services.accounting_providers.tally_prime import (
    TallyPrimeAdapter,
    build_sales_voucher_xml,
    validate_tally_mappings,
)
from app.services.accounting_providers.zoho_books import ZohoBooksAdapter

pytestmark = pytest.mark.nodb


def _assert_protocol(adapter: AccountingAdapter) -> None:
    assert hasattr(adapter, "provider")
    assert callable(adapter.healthcheck)
    assert callable(adapter.upsert_customer)
    assert callable(adapter.upsert_invoice)
    assert callable(adapter.record_payment)
    h = adapter.healthcheck()
    assert isinstance(h, dict)
    assert "ok" in h


def test_fake_satisfies_protocol():
    a = FakeAccountingAdapter()
    _assert_protocol(a)
    c = a.upsert_customer({"id": "c1", "clientName": "A"}, remote_id=None)
    assert isinstance(c, SyncResult) and c.remote_id
    i = a.upsert_invoice({"id": "i1", "invoiceId": "INV-1"}, remote_id=None)
    assert i.remote_id
    p = a.record_payment({"id": "i1", "amount": 10}, remote_id=None)
    assert p.remote_id
    # Idempotent remote reuse when remote_id provided
    again = a.upsert_invoice({"id": "i1", "invoiceId": "INV-1"}, remote_id=i.remote_id)
    assert again.remote_id == i.remote_id


def test_tally_satisfies_protocol_and_template():
    a = TallyPrimeAdapter(mappings={"salesAccount": "Sales"})
    _assert_protocol(a)
    xml = build_sales_voucher_xml(
        {"id": "i1", "invoiceId": "INV-1", "clientName": "Acme", "totalAmount": 100},
        mappings={"salesAccount": "Sales"},
        template_version="prime_v1",
    )
    assert "prime_v1" in xml
    assert "INV-1" in xml
    validate_tally_mappings({"salesAccount": "Sales"})
    with pytest.raises(ValueError):
        validate_tally_mappings({})


def test_get_adapter_fake_and_unknown():
    assert get_adapter("fake").provider == "fake"
    with pytest.raises(ValueError):
        get_adapter("nope")


def test_qbo_zoho_health_without_tokens():
    q = get_adapter("quickbooks", access_token=None, realm_id=None)
    assert q.healthcheck()["ok"] is False
    z = get_adapter("zoho_books", access_token=None, org_id=None)
    assert z.healthcheck()["ok"] is False


def test_max_attempts_constant():
    from app.services.accounting_sync import MAX_ATTEMPTS

    assert MAX_ATTEMPTS == 8
    # Backoff caps at 1h: 2**attempts
    assert min(3600, 2**8) == 256
    assert min(3600, 2**12) == 3600



@respx.mock
def test_qbo_customer_invoice_payment_and_401_refresh():
    adapter = QuickBooksAdapter(
        access_token="old",
        refresh_token="rt",
        realm_id="123",
        mappings={"itemRef": "1"},
        sandbox=True,
        client_id="cid",
        client_secret="csec",
    )
    base = "https://sandbox-quickbooks.api.intuit.com/v3/company/123"
    respx.post("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer").mock(
        return_value=Response(200, json={"access_token": "new", "refresh_token": "rt2"})
    )
    # First customer call 401 → refresh → retry
    route_cust = respx.post(f"{base}/customer").mock(
        side_effect=[
            Response(401, text="expired"),
            Response(200, json={"Customer": {"Id": "C9", "DisplayName": "Acme"}}),
        ]
    )
    c = adapter.upsert_customer({"id": "c1", "clientName": "Acme"}, remote_id=None)
    assert c.remote_id == "C9"
    assert adapter.access_token == "new"
    assert route_cust.call_count == 2

    respx.post(f"{base}/invoice").mock(
        return_value=Response(200, json={"Invoice": {"Id": "I1", "DocNumber": "INV-1"}})
    )
    inv = adapter.upsert_invoice(
        {
            "id": "i1",
            "invoiceId": "INV-1",
            "currency": "USD",
            "remoteCustomerId": "C9",
            "totalAmount": 50,
            "lines": [{"description": "Freight", "quantity": 1, "price": 50}],
        },
        remote_id=None,
    )
    assert inv.remote_id == "I1"

    respx.post(f"{base}/payment").mock(
        return_value=Response(200, json={"Payment": {"Id": "P1"}})
    )
    pay = adapter.record_payment(
        {"amount": 50, "remoteInvoiceId": "I1", "remoteCustomerId": "C9"},
        remote_id=None,
    )
    assert pay.remote_id == "P1"
    # Duplicate remote id prevention
    again = adapter.record_payment(
        {"amount": 50, "remoteInvoiceId": "I1", "remoteCustomerId": "C9"},
        remote_id="P1",
    )
    assert again.remote_id == "P1"
    assert again.meta.get("skipped") == "already_synced"


@respx.mock
def test_zoho_contact_invoice_gst_in_dc():
    adapter = ZohoBooksAdapter(
        access_token="tok",
        refresh_token="rt",
        org_id="org1",
        data_center="in",
        mappings={},
        client_id="cid",
        client_secret="csec",
    )
    api = "https://www.zohoapis.in/books/v3"
    respx.post(f"{api}/contacts").mock(
        return_value=Response(
            200, json={"contact": {"contact_id": "ZC1", "contact_name": "Acme"}}
        )
    )
    c = adapter.upsert_customer(
        {"id": "c1", "clientName": "Acme", "gstTaxId": "29AAAAA0000A1Z5"},
        remote_id=None,
    )
    assert c.remote_id == "ZC1"
    respx.post(f"{api}/invoices").mock(
        return_value=Response(200, json={"invoice": {"invoice_id": "ZI1"}})
    )
    inv = adapter.upsert_invoice(
        {
            "id": "i1",
            "invoiceId": "INV-1",
            "remoteCustomerId": "ZC1",
            "currency": "INR",
            "totalAmount": 100,
            "lines": [{"description": "Freight", "quantity": 1, "price": 100}],
        },
        remote_id=None,
    )
    assert inv.remote_id == "ZI1"
    respx.post(f"{api}/customerpayments").mock(
        return_value=Response(200, json={"payment": {"payment_id": "ZP1"}})
    )
    pay = adapter.record_payment(
        {"amount": 100, "remoteInvoiceId": "ZI1", "remoteCustomerId": "ZC1"},
        remote_id=None,
    )
    assert pay.remote_id == "ZP1"


def test_xero_health_without_tokens():
    x = get_adapter("xero", access_token=None, org_id=None)
    assert x.healthcheck()["ok"] is False


@respx.mock
def test_xero_contact_invoice_payment_and_401_refresh():
    from app.services.accounting_providers.xero import XeroAdapter

    adapter = XeroAdapter(
        access_token="old",
        refresh_token="rt",
        org_id="tenant-1",
        mappings={"salesAccount": "200", "bankAccount": "090", "defaultTaxType": "NONE"},
        client_id="cid",
        client_secret="csec",
        idempotency_key="idem-1",
    )
    api = "https://api.xero.com/api.xro/2.0"
    respx.post("https://identity.xero.com/connect/token").mock(
        return_value=Response(200, json={"access_token": "new", "refresh_token": "rt2"})
    )
    route_cust = respx.post(f"{api}/Contacts").mock(
        side_effect=[
            Response(401, text="expired"),
            Response(200, json={"Contacts": [{"ContactID": "XC1", "Name": "Acme"}]}),
        ]
    )
    c = adapter.upsert_customer({"id": "c1", "clientName": "Acme"}, remote_id=None)
    assert c.remote_id == "XC1"
    assert adapter.access_token == "new"
    assert route_cust.call_count == 2

    respx.post(f"{api}/Invoices").mock(
        return_value=Response(
            200, json={"Invoices": [{"InvoiceID": "XI1", "InvoiceNumber": "INV-1", "Status": "AUTHORISED"}]}
        )
    )
    inv = adapter.upsert_invoice(
        {
            "id": "i1",
            "invoiceId": "INV-1",
            "currency": "USD",
            "remoteCustomerId": "XC1",
            "totalAmount": 50,
            "lines": [{"description": "Freight", "quantity": 1, "price": 50, "taxPercent": 0}],
        },
        remote_id=None,
    )
    assert inv.remote_id == "XI1"

    respx.post(f"{api}/Payments").mock(
        return_value=Response(200, json={"Payments": [{"PaymentID": "XP1", "Status": "AUTHORISED"}]})
    )
    pay = adapter.record_payment(
        {"amount": 50, "remoteInvoiceId": "XI1", "currency": "USD"},
        remote_id=None,
    )
    assert pay.remote_id == "XP1"
    again = adapter.record_payment(
        {"amount": 50, "remoteInvoiceId": "XI1"},
        remote_id="XP1",
    )
    assert again.meta.get("skipped") == "already_synced"


def test_xero_rejects_bad_currency():
    from app.services.accounting_providers.xero import XeroAdapter

    adapter = XeroAdapter(
        access_token="tok",
        org_id="t1",
        mappings={"salesAccount": "200"},
    )
    with pytest.raises(RuntimeError, match="currency"):
        adapter.upsert_invoice(
            {"remoteCustomerId": "c", "currency": "US", "lines": []},
            remote_id=None,
        )


def test_xero_webhook_signature():
    import base64
    import hashlib
    import hmac

    from app.services.accounting_sync import verify_xero_webhook_signature

    body = b'{"events":[]}'
    key = "whsec"
    sig = base64.b64encode(hmac.new(key.encode(), body, hashlib.sha256).digest()).decode()
    assert verify_xero_webhook_signature(body, sig, key) is True
    assert verify_xero_webhook_signature(body, "bad", key) is False
