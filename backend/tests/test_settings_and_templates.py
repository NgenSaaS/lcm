from app.database import SessionLocal
from app.demo_seed import seed_demo_data


def test_brevo_settings_roundtrip(client, auth_headers):
    r = client.get("/api/settings/brevo", headers=auth_headers)
    assert r.status_code == 200
    assert r.json() == {}

    r = client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={"senderEmail": "noreply@test.com", "senderName": "Tests"},
    )
    assert r.status_code == 200
    assert r.json()["senderEmail"] == "noreply@test.com"

    r = client.get("/api/settings/brevo", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["senderName"] == "Tests"


def test_document_numbering_roundtrip(client, auth_headers):
    r = client.get("/api/settings/document-numbering", headers=auth_headers)
    assert r.status_code == 200
    body = r.json()
    assert body.get("configured") is False
    assert body["codeConventions"]["enquiry"]["prefix"] == "ENQ"

    r = client.put(
        "/api/settings/document-numbering",
        headers=auth_headers,
        json={
            "codeConventions": {
                "enquiry": {"prefix": "REQ", "suffix": "", "digits": 5, "appendDate": False, "separator": "-"},
            },
            "codeCounters": {"enquiry": 12, "quotation": 3, "invoice": 0},
        },
    )
    assert r.status_code == 200
    assert r.json()["configured"] is True
    assert r.json()["codeConventions"]["enquiry"]["prefix"] == "REQ"
    assert r.json()["codeCounters"]["enquiry"] == 12

    r = client.get("/api/app/shell", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["documentNumbering"]["codeConventions"]["enquiry"]["prefix"] == "REQ"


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
    assert body["apiKey"] == "xkeysib-test"
