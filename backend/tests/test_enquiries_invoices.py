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
    assert len(r.json()) == 1

    r = client.delete(f"/api/enquiries/{eid}", headers=auth_headers)
    assert r.status_code == 204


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
    assert len(r.json()) == 1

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
