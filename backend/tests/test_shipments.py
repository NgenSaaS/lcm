"""Shipment tracking — lifecycle, admin API, portal scoping."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy.orm import Session

from sqlalchemy import select

from app.models import Invoice, Shipment
from app.services.shipment_lifecycle import invoice_eligible_for_tracking
from tests.conftest import list_items


@pytest.fixture
def portal_token(client, auth_headers) -> str:
    """Create CRM client (auto portal user) + invoice (triggers shipment)."""
    uid = uuid.uuid4().hex[:10]
    pem = f"portalco-{uid}@test.com"
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": f"PortalCo-{uid}", "email": pem, "phone": "+1"},
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    initial = r.json()["portalInitialPassword"]

    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-TRACK",
            "billingAddress": "1 Test St",
            "items": [{"name": "Line", "quantity": 1, "price": 50, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    assert r.status_code == 201, r.text

    r = client.post("/api/auth/login", json={"email": pem, "password": initial})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    # Portal business APIs require completing the forced password change first.
    new_pw = f"PortalPass1!{uid}"
    r = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {token}"},
        json={"currentPassword": initial, "newPassword": new_pw},
    )
    assert r.status_code == 200, r.text
    r = client.post("/api/auth/login", json={"email": pem, "password": new_pw})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def test_invoice_creates_shipment_once(client, auth_headers, db_session: Session):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "ShipCo", "email": "ship@test.com", "phone": "+1"},
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-S1",
            "billingAddress": "Addr",
            "items": [{"name": "L", "quantity": 1, "price": 1, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    assert r.status_code == 201, r.text
    iid = r.json()["id"]

    rows = db_session.scalars(select(Shipment).where(Shipment.invoice_id == iid)).all()
    assert len(rows) == 1
    assert rows[0].tracking_public_id
    assert rows[0].status_code == "to_be_picked_up"

    r = client.put(
        f"/api/invoices/{iid}",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-S1",
            "billingAddress": "Addr",
            "items": [{"name": "L", "quantity": 1, "price": 2, "taxPercent": 0}],
            "paymentStatus": "Paid",
        },
    )
    assert r.status_code == 200
    rows2 = db_session.scalars(select(Shipment).where(Shipment.invoice_id == iid)).all()
    assert len(rows2) == 1
    assert rows2[0].id == rows[0].id


def test_invoice_eligible_for_tracking_rules():
    inv = Invoice(id="probe")
    inv.client_id = "c1"
    inv.payment_status_code = None
    assert invoice_eligible_for_tracking(inv) is False
    inv.payment_status_code = "Pending"
    assert invoice_eligible_for_tracking(inv) is True
    inv.client_id = None
    assert invoice_eligible_for_tracking(inv) is False


def test_admin_lists_and_patches_shipment(client, auth_headers, db_session: Session):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "PatchCo", "email": "patch@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-P",
            "billingAddress": "Addr",
            "items": [{"name": "L", "quantity": 1, "price": 1, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    iid = r.json()["id"]
    ship = db_session.scalars(select(Shipment).where(Shipment.invoice_id == iid)).one()

    r = client.get("/api/shipments", headers=auth_headers)
    assert r.status_code == 200
    ids = {x["id"] for x in list_items(r)}
    assert ship.id in ids

    r = client.patch(
        f"/api/shipments/{ship.id}",
        headers=auth_headers,
        json={"statusCode": "in_transit", "locationLabel": "Ocean", "latitude": 1.23, "longitude": 4.56},
    )
    assert r.status_code == 200, r.text
    assert r.json()["statusCode"] == "in_transit"
    assert r.json()["locationLabel"] == "Ocean"


def test_portal_sees_only_own_shipments(client, auth_headers, portal_token: str):
    h = {"Authorization": f"Bearer {portal_token}"}
    r = client.get("/api/portal/shipments", headers=h)
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data) >= 1
    tid = data[0]["trackingPublicId"]

    r = client.get(f"/api/portal/shipments/{tid}", headers=h)
    assert r.status_code == 200
    assert r.json()["trackingPublicId"] == tid

    r = client.get("/api/clients", headers=h)
    assert r.status_code == 403
