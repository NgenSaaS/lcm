import httpx
import respx


@respx.mock
def test_invoice_share_brevo_builds_pdfs_server_side(client, auth_headers):
    client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={
            "senderEmail": "noreply@test.com",
            "senderName": "CRM",
        },
    )
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "ShareCo", "email": "share@test.com", "phone": "+1"},
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    r = client.post(
        "/api/invoices",
        headers=auth_headers,
        json={
            "clientId": cid,
            "invoiceId": "INV-SHARE",
            "billingAddress": "123 Main St",
            "items": [{"name": "Freight", "quantity": 1, "price": 100, "taxPercent": 0}],
            "paymentStatus": "Pending",
        },
    )
    assert r.status_code == 201, r.text
    invoice_id = r.json()["id"]

    route = respx.post("https://api.brevo.com/v3/smtp/email").mock(
        return_value=httpx.Response(201, json={"messageId": "inv-share-1"})
    )
    r = client.post(
        f"/api/invoices/{invoice_id}/share/brevo",
        headers=auth_headers,
        json={
            "to": [{"email": "client@example.com"}],
            "subject": "Your invoice",
            "htmlContent": "<p>Please find attached.</p>",
            "attachInvoicePdf": True,
            "attachBlPdf": True,
        },
    )
    assert r.status_code == 200, r.text
    assert r.json()["messageId"] == "inv-share-1"
    assert route.called
    sent = route.calls.last.request.content.decode()
    assert "client@example.com" in sent
    assert "attachment" in sent


@respx.mock
def test_invoice_share_brevo_requires_auth(client):
    r = client.post(
        "/api/invoices/x/share/brevo",
        json={
            "to": [{"email": "a@test.com"}],
            "subject": "Hi",
            "htmlContent": "<p>x</p>",
        },
    )
    assert r.status_code == 401
