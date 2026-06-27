"""Tests for bulk import — clients and full CRM chain."""
from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook
from sqlalchemy import select

from app.models import Client, Enquiry, Invoice, Quotation, Shipment
from tests.conftest import list_items


def _workbook(headers: list[str], rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _upload(client, auth_headers, entity_type: str, filename: str, data: bytes):
    return client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": entity_type},
        files={
            "file": (
                filename,
                data,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )


def test_download_client_template(client, auth_headers):
    r = client.get("/api/import-jobs/templates/clients", headers=auth_headers)
    assert r.status_code == 200
    assert r.content[:2] == b"PK"


def test_upload_clients_sync(client, auth_headers):
    data = _workbook(
        ["clientName", "email", "phone", "companyName", "status"],
        [
            ["Bulk A", "bulka@test.com", "+1", "Bulk A Ltd", "Active"],
            ["Bulk B", "bulkb@test.com", "+2", "Bulk B Ltd", "Active"],
        ],
    )
    r = _upload(client, auth_headers, "clients", "clients.xlsx", data)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["successCount"] == 2
    assert body["rejectedCount"] == 0

    listed = client.get("/api/clients", headers=auth_headers)
    names = {c["clientName"] for c in list_items(listed)}
    assert "Bulk A" in names
    assert "Bulk B" in names


def test_upload_clients_auto_id_from_sequence(client, auth_headers, db_session):
    data = _workbook(
        ["clientName", "email", "phone"],
        [["Seq Co", "seq-co@test.com", "+1"]],
    )
    r = _upload(client, auth_headers, "clients", "clients.xlsx", data)
    assert r.status_code == 201, r.text
    row = db_session.scalar(select(Client).where(Client.email == "seq-co@test.com"))
    assert row is not None
    assert row.id.startswith("CLI-")


def test_upload_rejects_invalid_client_row(client, auth_headers):
    data = _workbook(
        ["clientName", "email", "phone"],
        [
            ["Good", "good@test.com", "+1"],
            ["", "bad@test.com", "+2"],
        ],
    )
    r = _upload(client, auth_headers, "clients", "clients.xlsx", data)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["successCount"] == 1
    assert body["rejectedCount"] == 1
    assert body["hasRejections"] is True

    job_id = body["id"]
    dl = client.get(f"/api/import-jobs/{job_id}/rejections", headers=auth_headers)
    assert dl.status_code == 200
    assert dl.content[:2] == b"PK"


def test_enquiry_uses_legacy_enquiry_id(client, auth_headers, db_session):
    clients_data = _workbook(
        ["clientName", "email", "phone"],
        [["Legacy Co", "legacy-co@test.com", "+1"]],
    )
    assert _upload(client, auth_headers, "clients", "c.xlsx", clients_data).json()["successCount"] == 1

    enq_data = _workbook(
        ["clientName", "enquiryId", "commodityDescription", "lineItemDescription"],
        [["Legacy Co", "LEGACY-ENQ-99", "Goods", "Initial line"]],
    )
    r = _upload(client, auth_headers, "enquiries", "e.xlsx", enq_data)
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 1

    enquiry = db_session.scalar(select(Enquiry).where(Enquiry.enquiry_id == "LEGACY-ENQ-99"))
    assert enquiry is not None


def test_full_import_chain_by_refs(client, auth_headers, db_session):
    # 1. Clients
    clients_data = _workbook(
        ["clientName", "email", "phone"],
        [["Chain Co", "chain-co@test.com", "+99"]],
    )
    r1 = _upload(client, auth_headers, "clients", "c.xlsx", clients_data)
    assert r1.status_code == 201, r1.text
    assert r1.json()["successCount"] == 1

    client_row = db_session.scalar(
        select(Client).where(Client.email == "chain-co@test.com")
    )
    assert client_row is not None

    # 2. Enquiry — client by name, auto enquiryId
    enq_data = _workbook(
        ["clientName", "commodityDescription", "lineItemDescription", "serviceType", "originCity", "destCity"],
        [["Chain Co", "Widgets", "Carton of widgets", "sea", "Shanghai", "Los Angeles"]],
    )
    r2 = _upload(client, auth_headers, "enquiries", "e.xlsx", enq_data)
    assert r2.status_code == 201, r2.text
    assert r2.json()["successCount"] == 1

    enquiry = db_session.scalar(select(Enquiry).where(Enquiry.client_id == client_row.id))
    assert enquiry is not None
    assert enquiry.enquiry_id and enquiry.enquiry_id.startswith("ENQ-")
    assert enquiry.status_code == "New"

    # 3. Quotation — enquiry ref + client name, auto quoteId
    q_data = _workbook(
        ["clientName", "enquiryRef", "itemName", "itemQuantity", "itemPrice"],
        [["Chain Co", enquiry.enquiry_id, "Ocean freight", 1, 1200]],
    )
    r3 = _upload(client, auth_headers, "quotations", "q.xlsx", q_data)
    assert r3.status_code == 201, r3.text
    assert r3.json()["successCount"] == 1

    quote = db_session.scalar(select(Quotation).where(Quotation.enquiry_id == enquiry.id))
    assert quote is not None
    assert quote.quote_id and quote.quote_id.startswith("Q-")

    # 4. Invoice — quote ref + client name
    inv_data = _workbook(
        ["clientName", "quoteRef", "billingAddress", "itemName", "itemQuantity", "itemPrice", "paymentStatus"],
        [["Chain Co", quote.quote_id, "1 Main St", "Freight line", 1, 1200, "Pending"]],
    )
    r4 = _upload(client, auth_headers, "invoices", "i.xlsx", inv_data)
    assert r4.status_code == 201, r4.text
    assert r4.json()["successCount"] == 1

    invoice = db_session.scalar(select(Invoice).where(Invoice.client_id == client_row.id))
    assert invoice is not None
    assert invoice.invoice_id and invoice.invoice_id.startswith("INV-")
    assert invoice.quote_id_text == quote.id

    # 5. BL — invoice ref + client name, BL ref auto on shipment
    bl_data = _workbook(
        ["clientName", "invoiceRef", "statusCode", "locationLabel"],
        [["Chain Co", invoice.invoice_id, "in_transit", "Pacific Ocean"]],
    )
    r5 = _upload(client, auth_headers, "bl", "bl.xlsx", bl_data)
    assert r5.status_code == 201, r5.text
    assert r5.json()["successCount"] == 1

    shipment = db_session.scalar(select(Shipment).where(Shipment.invoice_id == invoice.id))
    assert shipment is not None
    assert shipment.tracking_public_id.startswith("BL-")
    assert shipment.status_code == "in_transit"
    assert shipment.location_label == "Pacific Ocean"


def test_enquiry_line_items_import(client, auth_headers, db_session):
    clients_data = _workbook(
        ["clientName", "email", "phone"],
        [["Line Item Co", "line-item-co@test.com", "+1"]],
    )
    assert _upload(client, auth_headers, "clients", "c.xlsx", clients_data).json()["successCount"] == 1

    enq_data = _workbook(
        ["clientName", "commodityDescription", "lineItemDescription"],
        [["Line Item Co", "Goods", "Initial line"]],
    )
    assert _upload(client, auth_headers, "enquiries", "e.xlsx", enq_data).json()["successCount"] == 1

    enquiry = db_session.scalar(
        select(Enquiry).where(Enquiry.enquiry_id.isnot(None)).order_by(Enquiry.created_at.desc())
    )
    assert enquiry is not None

    li_data = _workbook(
        ["enquiryRef", "description", "quantity"],
        [
            [enquiry.enquiry_id, "Insurance add-on", 1],
            [enquiry.enquiry_id, "Port handling", 2],
        ],
    )
    r = _upload(client, auth_headers, "enquiry_line_items", "li.xlsx", li_data)
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 2

    detail = client.get(f"/api/enquiries/{enquiry.id}", headers=auth_headers)
    assert detail.status_code == 200
    lines = detail.json().get("lineItems") or []
    descriptions = {li["description"] for li in lines}
    assert "Insurance add-on" in descriptions
    assert "Port handling" in descriptions


def test_boss_denied_bulk_import(client, db_session):
    from app.models import User

    db_session.merge(
        User(
            id="u_test_boss",
            email="boss@test.com",
            name="Test Boss",
            role="boss",
            hashed_password=None,
        )
    )
    db_session.commit()
    login = client.post("/api/auth/login", json={"email": "boss@test.com"})
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    r = client.get("/api/import-jobs", headers=headers)
    assert r.status_code == 403

    data = _workbook(["clientName", "email", "phone"], [["X", "x@test.com", "+1"]])
    up = _upload(client, headers, "clients", "c.xlsx", data)
    assert up.status_code == 403


def test_sales_denied_bulk_import(client, db_session):
    from app.models import User

    db_session.merge(
        User(
            id="u_test_sales",
            email="sales@test.com",
            name="Test Sales",
            role="sales",
            hashed_password=None,
        )
    )
    db_session.commit()
    login = client.post("/api/auth/login", json={"email": "sales@test.com"})
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    r = client.get("/api/import-jobs", headers=headers)
    assert r.status_code == 403
