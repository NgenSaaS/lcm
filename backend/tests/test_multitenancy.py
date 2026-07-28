"""Multi-tenancy isolation and platform control-plane tests.

Covers: two tenants sharing an email, cross-tenant IDOR (clients + quotations),
suspended-workspace rejection, JWT tenant mismatch, and the platform API.
"""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.database import SessionLocal
from app.models import Tenant, User
from app.redis_cache import cache_delete
from app.services.tenant_provision import ensure_tenant_settings
from app.tenant_context import DEFAULT_TENANT_ID


SHARED_EMAIL = "owner@shared.com"
PLATFORM_EMAIL = "ops@lcm.example"


def _make_tenant(db, *, tid: str, slug: str, name: str, admin_email: str) -> None:
    db.add(
        Tenant(
            id=tid,
            slug=slug,
            name=name,
            status="active",
            created_at=datetime.now(timezone.utc),
        )
    )
    db.flush()
    ensure_tenant_settings(db, tid, name=name)
    db.add(
        User(
            id=f"u_{slug}_admin",
            tenant_id=tid,
            email=admin_email,
            name=f"{name} Admin",
            role="admin",
            is_super_user=True,
            hashed_password=None,  # AUTH_ALLOW_EMAIL_ONLY is true in tests
        )
    )
    db.commit()


@pytest.fixture
def tenants():
    """Two active tenants (acme + globex) sharing one admin email, plus a platform operator."""
    with SessionLocal() as db:
        _make_tenant(db, tid="t_acme", slug="acme", name="Acme", admin_email=SHARED_EMAIL)
        _make_tenant(db, tid="t_globex", slug="globex", name="Globex", admin_email=SHARED_EMAIL)
        db.add(
            User(
                id="u_platform_ops",
                tenant_id=None,
                email=PLATFORM_EMAIL,
                name="Platform Ops",
                role="admin",
                is_platform_admin=True,
                hashed_password=None,
            )
        )
        db.commit()
    yield
    with SessionLocal() as db:
        # Cascade removes tenant users / settings / CRM rows; platform user is tenant-less.
        db.query(Tenant).filter(Tenant.id != DEFAULT_TENANT_ID).delete(synchronize_session=False)
        db.query(User).filter(User.is_platform_admin.is_(True)).delete(synchronize_session=False)
        db.commit()
    for slug in ("acme", "globex"):
        cache_delete(f"crm:tenant:slug:{slug}")


def _login(client, slug: str, email: str = SHARED_EMAIL) -> str:
    r = client.post("/api/auth/login", json={"email": email}, headers={"X-Tenant-Slug": slug})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(token: str, slug: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "X-Tenant-Slug": slug}


def _new_client(client, headers: dict[str, str], name: str = "C1") -> str:
    r = client.post(
        "/api/clients",
        headers=headers,
        json={"clientName": name, "email": "c@x.com", "phone": "+1-555-0101"},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


# ---------------------------------------------------------------------------


def test_same_email_resolves_per_tenant(client, tenants):
    acme = _login(client, "acme")
    globex = _login(client, "globex")

    me_a = client.get("/api/auth/me", headers=_h(acme, "acme")).json()
    me_g = client.get("/api/auth/me", headers=_h(globex, "globex")).json()

    assert me_a["tenantId"] == "t_acme"
    assert me_a["tenantSlug"] == "acme"
    assert me_g["tenantId"] == "t_globex"
    assert me_g["tenantSlug"] == "globex"
    assert me_a["email"] == me_g["email"] == SHARED_EMAIL
    assert me_a["id"] != me_g["id"]


def test_cross_tenant_client_idor_returns_404(client, tenants):
    acme = _login(client, "acme")
    globex = _login(client, "globex")

    cid = _new_client(client, _h(acme, "acme"), name="AcmeClient")

    # Owner tenant can read it.
    assert client.get(f"/api/clients/{cid}", headers=_h(acme, "acme")).status_code == 200
    # Other tenant must not see it.
    assert client.get(f"/api/clients/{cid}", headers=_h(globex, "globex")).status_code == 404
    # Cross-tenant mutation is also blocked.
    assert client.delete(f"/api/clients/{cid}", headers=_h(globex, "globex")).status_code == 404


def test_cross_tenant_quotation_idor_returns_404(client, tenants):
    acme = _login(client, "acme")
    globex = _login(client, "globex")

    cid = _new_client(client, _h(acme, "acme"), name="AcmeQClient")
    r = client.post(
        "/api/quotations",
        headers=_h(acme, "acme"),
        json={
            "quoteId": "Q-1",
            "clientId": cid,
            "status": "Sent",
            "currency": "USD",
            "items": [{"name": "Freight", "quantity": 1, "price": 100, "taxPercent": 0}],
        },
    )
    assert r.status_code == 201, r.text
    qid = r.json()["id"]

    assert client.get(f"/api/quotations/{qid}", headers=_h(acme, "acme")).status_code == 200
    assert client.get(f"/api/quotations/{qid}", headers=_h(globex, "globex")).status_code == 404


def test_suspended_tenant_is_rejected(client, tenants):
    token = _login(client, "acme")
    # Confirm it works while active.
    assert client.get("/api/auth/me", headers=_h(token, "acme")).status_code == 200

    with SessionLocal() as db:
        db.query(Tenant).filter(Tenant.id == "t_acme").update({"status": "suspended"})
        db.commit()
    cache_delete("crm:tenant:slug:acme")

    r = client.get("/api/auth/me", headers=_h(token, "acme"))
    assert r.status_code == 403
    assert "suspend" in r.json()["detail"].lower()
    # Login is refused too.
    r = client.post("/api/auth/login", json={"email": SHARED_EMAIL}, headers={"X-Tenant-Slug": "acme"})
    assert r.status_code == 403


def test_jwt_tenant_mismatch_is_rejected(client, tenants):
    acme = _login(client, "acme")
    # Present an Acme token against the Globex workspace.
    r = client.get("/api/auth/me", headers=_h(acme, "globex"))
    assert r.status_code == 401
    assert "tenant" in r.json()["detail"].lower()


# ---------------------------------------------------------------------------
# Platform control-plane
# ---------------------------------------------------------------------------

PLATFORM_HOST = {"Host": "platform.testserver"}


def _platform_login(client) -> str:
    r = client.post(
        "/api/auth/login",
        json={"email": PLATFORM_EMAIL},
        headers=PLATFORM_HOST,
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def test_platform_requires_platform_admin(client, tenants):
    # A tenant admin cannot reach the control plane.
    acme = _login(client, "acme")
    r = client.get("/api/platform/tenants", headers={"Authorization": f"Bearer {acme}"})
    assert r.status_code in (401, 403)


def test_platform_provisions_and_manages_tenants(client, tenants):
    token = _platform_login(client)
    auth = {"Authorization": f"Bearer {token}"}

    # Provision a brand-new tenant + admin.
    r = client.post(
        "/api/platform/tenants",
        headers=auth,
        json={
            "slug": "newco",
            "name": "New Co",
            "adminEmail": "boss@newco.example",
            "adminName": "Boss",
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    new_id = body["tenant"]["id"]
    assert body["tenant"]["slug"] == "newco"
    assert body["adminEmail"] == "boss@newco.example"
    assert len(body["adminPassword"]) >= 8

    # It shows up in the list and by id.
    listing = client.get("/api/platform/tenants", headers=auth)
    assert listing.status_code == 200
    slugs = {t["slug"] for t in listing.json()["items"]}
    assert {"newco", "acme", "globex"}.issubset(slugs)

    got = client.get(f"/api/platform/tenants/{new_id}", headers=auth)
    assert got.status_code == 200
    assert got.json()["status"] == "active"

    # Suspend then re-activate.
    r = client.patch(f"/api/platform/tenants/{new_id}", headers=auth, json={"status": "suspended"})
    assert r.status_code == 200
    assert r.json()["status"] == "suspended"

    # The provisioned admin can log into the new workspace after re-activation.
    client.patch(f"/api/platform/tenants/{new_id}", headers=auth, json={"status": "active"})
    login = client.post(
        "/api/auth/login",
        json={"email": "boss@newco.example", "password": body["adminPassword"]},
        headers={"X-Tenant-Slug": "newco"},
    )
    assert login.status_code == 200, login.text

    # Add a second admin to the tenant.
    r = client.post(
        f"/api/platform/tenants/{new_id}/admins",
        headers=auth,
        json={"email": "second@newco.example", "name": "Second"},
    )
    assert r.status_code == 201, r.text
    assert r.json()["email"] == "second@newco.example"


def test_platform_rejects_duplicate_slug(client, tenants):
    token = _platform_login(client)
    auth = {"Authorization": f"Bearer {token}"}
    r = client.post(
        "/api/platform/tenants",
        headers=auth,
        json={"slug": "acme", "name": "Dup", "adminEmail": "x@dup.example"},
    )
    assert r.status_code == 409
