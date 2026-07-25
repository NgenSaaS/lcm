"""Auto-provisioned client portal users and password policy."""
from __future__ import annotations

import uuid

from tests.conftest import list_items


def test_create_client_provisions_portal_user(client, auth_headers):
    uid = uuid.uuid4().hex[:8]
    email = f"clientco-{uid}@test.com"
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={
            "clientName": f"Co {uid}",
            "email": email,
            "phone": "+1",
            "status": "Active",
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    initial = body.get("portalInitialPassword")
    assert initial and len(initial) >= 16

    users = client.get("/api/users?category=client", headers=auth_headers)
    assert users.status_code == 200
    match = [u for u in list_items(users) if u["email"] == email.lower()]
    assert len(match) == 1
    assert match[0]["role"] == "client_portal"
    assert match[0]["mustChangePassword"] is True

    login = client.post("/api/auth/login", json={"email": email, "password": initial})
    assert login.status_code == 200
    assert login.json().get("mustChangePassword") is True


def test_portal_user_must_change_password(client, auth_headers):
    uid = uuid.uuid4().hex[:8]
    email = f"pw-{uid}@test.com"
    cr = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": f"Pw {uid}", "email": email, "phone": "+1"},
    )
    assert cr.status_code == 201
    initial = cr.json()["portalInitialPassword"]

    login = client.post("/api/auth/login", json={"email": email, "password": initial})
    body = login.json()
    token = body.get("access_token") or body.get("accessToken")
    h = {"Authorization": f"Bearer {token}"}

    ch = client.post(
        "/api/auth/change-password",
        headers=h,
        json={"currentPassword": initial, "newPassword": "NewSecure99!x"},
    )
    assert ch.status_code == 200, ch.text
    assert ch.json().get("mustChangePassword") is False

    login2 = client.post("/api/auth/login", json={"email": email, "password": "NewSecure99!x"})
    assert login2.status_code == 200
    assert login2.json().get("mustChangePassword") is False


def test_portal_apis_blocked_until_password_changed(client, auth_headers):
    uid = uuid.uuid4().hex[:8]
    email = f"gate-{uid}@test.com"
    cr = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": f"Gate {uid}", "email": email, "phone": "+1"},
    )
    assert cr.status_code == 201
    initial = cr.json()["portalInitialPassword"]
    login = client.post("/api/auth/login", json={"email": email, "password": initial})
    token = login.json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    # /me allowed
    assert client.get("/api/auth/me", headers=h).status_code == 200
    # portal business APIs blocked
    r = client.get("/api/portal/enquiries", headers=h)
    assert r.status_code == 403
    assert "password" in r.json()["detail"].lower()


def test_demo_seed_backfill_creates_portal_user_for_sample_client(client, auth_headers):
    """Demo backfill targets sample_cli_* / bulk_cli_* rows (e.g. after re-seed skips existing clients)."""
    uid = uuid.uuid4().hex[:8]
    cid = f"sample_cli_test_{uid}"
    email = f"backfill-{uid}@test.com"
    r1 = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"id": cid, "clientName": f"Backfill {uid}", "email": email, "phone": "+1"},
    )
    assert r1.status_code == 201

    from app.database import SessionLocal
    from app.models import User
    from app.demo_seed import _ensure_portal_users_for_seeded_clients
    from sqlalchemy import delete

    with SessionLocal() as db:
        db.execute(delete(User).where(User.client_id == cid, User.role == "client_portal"))
        db.commit()
        n = _ensure_portal_users_for_seeded_clients(db)
        db.commit()
    assert n >= 1

    users = client.get("/api/users?category=client", headers=auth_headers)
    match = [u for u in list_items(users) if (u.get("clientId") or u.get("client_id")) == cid]
    assert len(match) == 1
    assert match[0]["email"] == email.lower()


def test_cannot_manually_create_client_portal_user(client, auth_headers):
    r = client.post(
        "/api/users",
        headers=auth_headers,
        json={
            "email": f"manual-{uuid.uuid4().hex[:6]}@test.com",
            "name": "Manual",
            "role": "client_portal",
            "clientId": "nonexistent",
        },
    )
    assert r.status_code == 400
