from tests.conftest import list_items


def test_enquiry_rejects_unknown_field(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "X", "email": "x@x.com", "phone": "1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/enquiries",
        headers=auth_headers,
        json={
            "clientId": cid,
            "commodityDescription": "C",
            "lineItems": [{"description": "L", "quantity": 1}],
            "notARealField": 1,
        },
    )
    assert r.status_code == 422


def test_enquiry_update_rejects_read_only_aliases(client, auth_headers):
    """Bootstrap JSON includes notes/expectedValue/description/createdAt — must not be sent on PUT."""
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "AliasCo", "email": "alias@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/enquiries",
        headers=auth_headers,
        json={
            "clientId": cid,
            "commodityDescription": "Goods",
            "lineItems": [{"description": "Line 1", "quantity": 1}],
        },
    )
    eid = r.json()["id"]
    r = client.put(
        f"/api/enquiries/{eid}",
        headers=auth_headers,
        json={
            "clientId": cid,
            "commodityDescription": "Goods",
            "lineItems": [{"description": "Line 1", "quantity": 1}],
            "notes": "read alias",
            "description": "read alias",
            "expectedValue": 99,
            "createdAt": "2026-05-19T06:35:10Z",
            "updatedAt": "2026-05-19T06:35:10Z",
        },
    )
    assert r.status_code == 422


def test_enquiry_pricing_update(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "PriceCo", "email": "price@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/enquiries",
        headers=auth_headers,
        json={
            "clientId": cid,
            "commodityDescription": "Furniture",
            "lineItems": [
                {
                    "id": "li_1",
                    "description": "40HC dry",
                    "quantity": 1,
                    "assignedPricingUserIds": ["u_test_admin"],
                }
            ],
            "assignedPricingUserIds": ["u_test_admin"],
        },
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    r = client.put(
        f"/api/enquiries/{eid}",
        headers=auth_headers,
        json={
            "clientId": cid,
            "commodityDescription": "Furniture",
            "lineItems": [
                {
                    "id": "li_1",
                    "description": "40HC dry",
                    "quantity": 1,
                    "assignedPricingUserIds": ["u_test_admin"],
                }
            ],
            "assignedPricingUserIds": ["u_test_admin"],
            "pricingByUser": {
                "u_test_admin": {
                    "li_1": [
                        {"id": "pq1", "label": "Option A", "amount": 1200, "currency": "USD"},
                        {"id": "pq2", "label": "Option B", "amount": 980, "currency": "USD"},
                    ]
                }
            },
        },
    )
    assert r.status_code == 200, r.text
    got = r.json()["pricingByUser"]["u_test_admin"]["li_1"]
    assert len(got) == 2
    assert got[0]["label"] == "Option A"


def test_enquiry_crud(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={
            "clientName": "EnqCo",
            "email": "enq@test.com",
            "phone": "+1",
        },
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    r = client.post(
        "/api/enquiries",
        headers=auth_headers,
        json={
            "clientId": cid,
            "enquiryId": "E-1",
            "status": "New",
            "commodityDescription": "Widgets",
            "lineItems": [{"description": "Freight", "quantity": 1}],
        },
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]

    r = client.get("/api/enquiries", headers=auth_headers)
    assert r.status_code == 200
    assert len(list_items(r)) == 1

    r = client.delete(f"/api/enquiries/{eid}", headers=auth_headers)
    assert r.status_code == 204


def test_quotation_create_rejects_created_at(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "QCo", "email": "q@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/quotations",
        headers=auth_headers,
        json={
            "clientId": cid,
            "quoteId": "Q-RO",
            "status": "Draft",
            "items": [{"name": "Freight", "quantity": 1, "price": 50, "taxPercent": 0}],
            "createdAt": "2026-05-19T16:54:46.504Z",
        },
    )
    assert r.status_code == 422


def test_invoice_create_rejects_created_at(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "ICo", "email": "i@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-RO",
            "billingAddress": "1 Road",
            "items": [{"name": "Freight", "quantity": 1, "price": 10, "taxPercent": 0}],
            "paymentStatus": "Pending",
            "createdAt": "2026-05-19T16:54:46.504Z",
        },
    )
    assert r.status_code == 422


def test_invoice_crud(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={
            "clientName": "InvCo",
            "email": "inv@test.com",
            "phone": "+1",
        },
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-1",
            "billingAddress": "123 Main St",
            "items": [{"name": "Freight", "quantity": 1, "price": 100, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    assert r.status_code == 201, r.text
    iid = r.json()["id"]

    r = client.get("/api/invoices", headers=auth_headers)
    assert r.status_code == 200
    assert len(list_items(r)) == 1

    r = client.put(
        f"/api/invoices/{iid}",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-1",
            "billingAddress": "123 Main St",
            "items": [{"name": "Freight", "quantity": 1, "price": 100, "taxPercent": 0}],
            "paymentStatus": "Paid",
        },
    )
    assert r.status_code == 200
    assert r.json()["paymentStatus"] == "Paid"

    r = client.get(f"/api/invoices/{iid}/documents/invoice", headers=auth_headers)
    assert r.status_code == 200
    assert r.headers.get("content-type", "").startswith("application/pdf")

    r = client.get(f"/api/invoices/{iid}/documents/bl", headers=auth_headers)
    assert r.status_code == 200
    assert r.headers.get("content-type", "").startswith("application/pdf")


def test_invoice_document_variant_invalid(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "XCo", "email": "xco@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-V",
            "billingAddress": "Addr",
            "items": [{"name": "Freight", "quantity": 1, "price": 10, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    iid = r.json()["id"]
    r = client.get(
        f"/api/invoices/{iid}/documents/invoice?variant=ocean_freight",
        headers=auth_headers,
    )
    assert r.status_code == 422
