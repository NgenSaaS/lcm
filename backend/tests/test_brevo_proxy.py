import httpx
import pytest
import respx


@respx.mock
def test_brevo_proxy_success(client, auth_headers):
    route = respx.post("https://api.brevo.com/v3/smtp/email").mock(
        return_value=httpx.Response(201, json={"messageId": "mid-1"})
    )
    payload = {
        "sender": {"email": "a@test.com", "name": "A"},
        "to": [{"email": "b@test.com"}],
        "subject": "Hi",
        "htmlContent": "<p>x</p>",
    }
    r = client.post("/api/brevo/send", headers=auth_headers, json={"payload": payload})
    # FastAPI returns 200 with JSON body; upstream Brevo may use 201 — we do not forward that code.
    assert r.status_code == 200
    assert r.json()["messageId"] == "mid-1"
    assert route.called
    sent = route.calls.last.request.content.decode()
    assert "b@test.com" in sent


@respx.mock
def test_brevo_proxy_forwards_error(client, auth_headers):
    respx.post("https://api.brevo.com/v3/smtp/email").mock(
        return_value=httpx.Response(400, json={"message": "Invalid"})
    )
    r = client.post(
        "/api/brevo/send",
        headers=auth_headers,
        json={"payload": {"sender": {"email": "a@test.com"}, "to": [{"email": "b@test.com"}]}},
    )
    assert r.status_code == 400


def test_brevo_proxy_requires_auth(client):
    r = client.post("/api/brevo/send", json={"payload": {}})
    assert r.status_code == 401


def test_brevo_proxy_no_api_key(client, auth_headers):
    from unittest.mock import MagicMock, patch

    fake = MagicMock()
    fake.brevo_api_key = ""
    fake.brevo_api_url = "https://api.brevo.com/v3/smtp/email"
    fake.brevo_max_recipients_per_send = 50
    with patch("app.services.brevo_send.get_settings", return_value=fake):
        r = client.post(
            "/api/brevo/send",
            headers=auth_headers,
            json={"payload": {"sender": {"email": "a@test.com"}, "to": [{"email": "b@test.com"}]}},
        )
    assert r.status_code == 503
    assert "Brevo" in r.json()["detail"]


@respx.mock
def test_brevo_proxy_uses_db_api_key_when_env_empty(client, auth_headers):
    from unittest.mock import MagicMock, patch

    route = respx.post("https://api.brevo.com/v3/smtp/email").mock(
        return_value=httpx.Response(201, json={"messageId": "mid-db"})
    )
    fake = MagicMock()
    fake.brevo_api_key = ""
    fake.brevo_api_url = "https://api.brevo.com/v3/smtp/email"
    fake.brevo_max_recipients_per_send = 50
    client.put(
        "/api/settings/brevo",
        headers=auth_headers,
        json={
            "senderEmail": "noreply@test.com",
            "apiKey": "xkeysib-from-settings",
        },
    )
    with patch("app.services.brevo_send.get_settings", return_value=fake):
        r = client.post(
            "/api/brevo/send",
            headers=auth_headers,
            json={
                "payload": {
                    "sender": {"email": "noreply@test.com"},
                    "to": [{"email": "b@test.com"}],
                    "subject": "Hi",
                    "htmlContent": "<p>x</p>",
                }
            },
        )
    assert r.status_code == 200
    assert route.called
    assert route.calls.last.request.headers["api-key"] == "xkeysib-from-settings"
