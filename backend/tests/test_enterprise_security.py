"""Enterprise security — refresh tokens, revocation, audit trail."""
from __future__ import annotations

import uuid

from app.security import decode_token, is_jti_revoked
from app.services.token_revocation import revoke_jti


def test_login_returns_refresh_token(client):
    r = client.post("/api/auth/login", json={"email": "admin@test.com"})
    assert r.status_code == 200
    data = r.json()
    assert data.get("refresh_token")


def test_refresh_issues_new_pair(client):
    login = client.post("/api/auth/login", json={"email": "admin@test.com"})
    refresh = login.json()["refresh_token"]
    r = client.post("/api/auth/refresh", json={"refresh_token": refresh})
    assert r.status_code == 200
    body = r.json()
    assert body["access_token"]
    assert body["refresh_token"]
    assert body["refresh_token"] != refresh


def test_logout_revokes_access_token(client):
    login = client.post("/api/auth/login", json={"email": "admin@test.com"})
    access = login.json()["access_token"]
    refresh = login.json()["refresh_token"]
    headers = {"Authorization": f"Bearer {access}"}
    r = client.post("/api/auth/logout", headers=headers, json={"refresh_token": refresh})
    assert r.status_code == 204
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 401


def test_client_create_writes_audit_log(client, auth_headers):
    uid = uuid.uuid4().hex[:8]
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": f"AuditCo {uid}", "email": f"audit-{uid}@test.com", "phone": "+1"},
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    logs = client.get("/api/audit-logs?entity_type=client", headers=auth_headers)
    assert logs.status_code == 200
    items = logs.json()["items"]
    assert any(i["entityId"] == cid and i["action"] == "create" for i in items)


def test_oauth_providers_empty_when_disabled(client):
    r = client.get("/api/auth/oauth/providers")
    assert r.status_code == 200
    assert r.json()["providers"] == []


def test_revoked_jti_blocks_access():
    from app.security import create_access_token, decode_token
    from app.services.token_revocation import revoke_jti

    token, jti, ttl = create_access_token("u_test_admin", {"email": "admin@test.com", "role": "admin"})
    revoke_jti(jti, ttl)
    assert decode_token(token) is None
