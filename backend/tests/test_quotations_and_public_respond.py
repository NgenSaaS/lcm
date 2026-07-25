import uuid

import pytest

from tests.conftest import list_items


def _client_id(client, auth_headers) -> str:
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "QCo", "email": f"q-{uuid.uuid4().hex[:8]}@test.com", "phone": "+1"},
    )
    assert r.status_code == 201
    return r.json()["id"]


def _create_quotation_with_token(client, auth_headers, *, status="Sent"):
    cid = _client_id(client, auth_headers)
    body = {
        "quoteId": "Q-100",
        "clientId": cid,
        "status": status,
        "clientResponseToken": "client-forged-token",
        "currency": "USD",
        "items": [{"name": "Freight", "quantity": 1, "price": 100, "taxPercent": 10}],
    }
    r = client.post("/api/quotations", headers=auth_headers, json=body)
    assert r.status_code == 201
    row = r.json()
    token = row.get("clientResponseToken")
    assert token and token != "client-forged-token" and len(token) >= 32
    return row["id"], token


def test_quotation_list_create_get(client, auth_headers):
    qid, _ = _create_quotation_with_token(client, auth_headers)
    r = client.get("/api/quotations", headers=auth_headers)
    assert r.status_code == 200
    assert len(list_items(r)) == 1
    r = client.get(f"/api/quotations/{qid}", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["quoteId"] == "Q-100"


def test_public_respond_get_shows_confirm_only(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.get(f"/api/public/quotations/{qid}/respond/{tok}", params={"action": "accept"})
    assert r.status_code == 200
    assert "confirm" in r.text.lower()
    assert "<form" in r.text.lower()
    r = client.get(f"/api/quotations/{qid}", headers=auth_headers)
    assert r.json()["status"] == "Sent"


def test_public_respond_get_then_form_post_accept(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.post(
        f"/api/public/quotations/{qid}/respond/{tok}",
        data={"action": "accept"},
    )
    assert r.status_code == 200
    assert "accepted" in r.text.lower()
    r = client.get(f"/api/quotations/{qid}", headers=auth_headers)
    body = r.json()
    assert body["status"] == "Accepted"
    assert not body.get("clientResponseToken")


def test_public_respond_post_json(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.post(
        f"/api/public/quotations/{qid}/respond/{tok}",
        json={"action": "accept"},
    )
    assert r.status_code == 200
    assert r.json() == {"ok": True, "status": "Accepted"}


def test_public_respond_wrong_token(client, auth_headers):
    qid, _ = _create_quotation_with_token(client, auth_headers)
    r = client.get(f"/api/public/quotations/{qid}/respond/wrong", params={"action": "accept"})
    assert r.status_code == 404


def test_public_respond_unknown_quotation(client):
    r = client.get("/api/public/quotations/nope/respond/t", params={"action": "accept"})
    assert r.status_code == 404


def test_public_respond_double_accept_conflict(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    assert (
        client.post(
            f"/api/public/quotations/{qid}/respond/{tok}",
            json={"action": "accept"},
        ).status_code
        == 200
    )
    r = client.post(
        f"/api/public/quotations/{qid}/respond/{tok}",
        json={"action": "reject"},
    )
    assert r.status_code in (404, 409)


@pytest.mark.parametrize("action", ["accept", "Accept", " ACCEPT "])
def test_public_respond_action_case_insensitive(client, auth_headers, action):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.post(
        f"/api/public/quotations/{qid}/respond/{tok}",
        json={"action": action},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "Accepted"


def test_public_respond_invalid_action(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.post(
        f"/api/public/quotations/{qid}/respond/{tok}",
        json={"action": "maybe"},
    )
    assert r.status_code == 400


def test_legacy_query_redirects_to_path(client, auth_headers):
    qid, tok = _create_quotation_with_token(client, auth_headers)
    r = client.get(
        f"/api/public/quotations/{qid}/respond",
        params={"action": "accept", "token": tok},
        follow_redirects=False,
    )
    assert r.status_code == 302
    assert f"/respond/{tok}" in r.headers.get("location", "")
