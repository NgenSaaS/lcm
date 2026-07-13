from app.database import SessionLocal
from app.demo_seed import seed_demo_data


def test_brevo_settings_roundtrip(client, auth_headers):
    r = client.get("/api/settings/brevo", headers=auth_headers)
    assert r.status_code == 200
    assert r.json() == {}

    r = client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={"senderEmail": "noreply@test.com", "senderName": "Tests", "apiKey": "xkeysib-secret-key-1234"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["senderEmail"] == "noreply@test.com"
    assert body.get("apiKeyConfigured") is True
    assert body.get("apiKey", "").startswith("*")
    assert body["apiKey"].endswith("1234")

    r = client.get("/api/settings/brevo", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["senderName"] == "Tests"
    assert r.json()["apiKey"].startswith("*")

    # Masked key in PUT body must not overwrite stored secret.
    r = client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={"senderEmail": "noreply@test.com", "senderName": "Tests", "apiKey": r.json()["apiKey"]},
    )
    assert r.status_code == 200
    assert r.json()["apiKey"].endswith("1234")


def test_ui_settings_roundtrip(client, auth_headers):
    r = client.put("/api/settings/ui", headers=auth_headers, json={"sidebarCollapsed": True})
    assert r.status_code == 200
    r = client.get("/api/settings/ui", headers=auth_headers)
    assert r.status_code == 200
    assert r.json().get("sidebarCollapsed") is True


def test_email_templates_crud(client, auth_headers):
    r = client.get("/api/email-templates", headers=auth_headers)
    assert r.status_code == 200
    assert r.json() == []

    r = client.post(
        "/api/email-templates",
        headers=auth_headers,
        json={"id": "tpl_1", "name": "Welcome", "body": "Hi {{recipientName}}"},
    )
    assert r.status_code == 201
    assert r.json()["name"] == "Welcome"

    r = client.get("/api/email-templates", headers=auth_headers)
    assert len(r.json()) == 1

    r = client.put(
        "/api/email-templates/tpl_1",
        headers=auth_headers,
        json={"name": "Welcome!", "body": "Hello"},
    )
    assert r.status_code == 200
    assert r.json()["name"] == "Welcome!"

    r = client.delete("/api/email-templates/tpl_1", headers=auth_headers)
    assert r.status_code == 204

    r = client.get("/api/email-templates", headers=auth_headers)
    assert r.json() == []


def test_email_template_404(client, auth_headers):
    r = client.put(
        "/api/email-templates/missing",
        headers=auth_headers,
        json={"name": "x"},
    )
    assert r.status_code == 404


def test_ensure_default_invoice_template(client, auth_headers):
    r = client.post(
        "/api/email-templates",
        headers=auth_headers,
        json={
            "id": "tpl_quotation_only",
            "name": "Quote",
            "category": "quotation",
            "subjectTemplate": "Q",
            "bodyHtmlTemplate": "<p>Q</p>",
        },
    )
    assert r.status_code == 201

    r = client.get("/api/app/shell", headers=auth_headers)
    assert r.status_code == 200
    categories = {t["category"] for t in r.json().get("emailTemplates") or []}
    assert "invoice" in categories
    assert any(t["category"] == "invoice" and t["name"] == "Share invoice (client)" for t in r.json()["emailTemplates"])


def test_public_branding_no_auth(client):
    r = client.get("/api/public/branding")
    assert r.status_code == 200
    body = r.json()
    assert "applicationName" in body
    assert "applicationLogoUrl" in body


def test_demo_seed_preserves_configured_brevo(client, auth_headers):
    import app.demo_seed as demo_seed_module

    r = client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={
            "senderEmail": "ops@mycompany.example",
            "senderName": "My Co",
            "apiKey": "xkeysib-test",
        },
    )
    assert r.status_code == 200

    with SessionLocal() as db:
        demo_seed_module.BULK_COUNT = 2
        seed_demo_data(db, replace=True)

    r = client.get("/api/settings/brevo", headers=auth_headers)
    assert r.status_code == 200
    body = r.json()
    assert body["senderEmail"] == "ops@mycompany.example"
    assert body.get("apiKeyConfigured") is True
    assert body["apiKey"].startswith("*")
    assert body["apiKey"].endswith("test")
