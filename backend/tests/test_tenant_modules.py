"""Tenant module enable/disable: cascade, soft-disable retention, isolation."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.database import SessionLocal
from app.models import Enquiry, Tenant, User
from app.redis_cache import cache_delete
from app.services.tenant_modules import (
    ALWAYS_ON_CODES,
    TOGGLEABLE_CODES,
    bust_modules_cache,
    ensure_tenant_modules,
    get_modules_map,
    resolve_effective,
    set_modules,
)
from app.services.tenant_provision import ensure_tenant_settings
from app.tenant_context import DEFAULT_TENANT_ID

SHARED_EMAIL = "modowner@example.com"
PLATFORM_EMAIL = "modops@lcm.example"
PLATFORM_HOST = {"Host": "platform.testserver"}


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
    ensure_tenant_modules(db, tid)
    db.add(
        User(
            id=f"u_{slug}_admin",
            tenant_id=tid,
            email=admin_email,
            name=f"{name} Admin",
            role="admin",
            is_super_user=True,
            hashed_password=None,
        )
    )
    db.commit()


@pytest.fixture
def module_tenants():
    with SessionLocal() as db:
        _make_tenant(db, tid="t_moda", slug="moda", name="Mod A", admin_email=SHARED_EMAIL)
        _make_tenant(db, tid="t_modb", slug="modb", name="Mod B", admin_email=SHARED_EMAIL)
        db.add(
            User(
                id="u_mod_platform",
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
        db.query(Tenant).filter(Tenant.id.in_(("t_moda", "t_modb"))).delete(
            synchronize_session=False
        )
        db.query(User).filter(User.id == "u_mod_platform").delete(synchronize_session=False)
        db.commit()
    for slug in ("moda", "modb"):
        cache_delete(f"crm:tenant:slug:{slug}")
    for tid in ("t_moda", "t_modb"):
        bust_modules_cache(tid)


def _login(client, slug: str, email: str = SHARED_EMAIL) -> str:
    r = client.post("/api/auth/login", json={"email": email}, headers={"X-Tenant-Slug": slug})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _platform_login(client) -> str:
    r = client.post(
        "/api/auth/login",
        json={"email": PLATFORM_EMAIL},
        headers=PLATFORM_HOST,
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(token: str, slug: str | None = None, *, platform: bool = False) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {token}"}
    if platform:
        headers.update(PLATFORM_HOST)
    if slug:
        headers["X-Tenant-Slug"] = slug
    return headers


def test_resolve_effective_disable_clients_cascades():
    after = resolve_effective({"clients": False})
    assert after["clients"] is False
    assert after["enquiries"] is False
    assert after["quotations"] is False
    assert after["invoices"] is False
    assert after["shipments"] is False
    assert after["client_portal"] is False
    assert after["reports"] is True


def test_resolve_effective_enable_shipments_enables_prereqs():
    base_off = {code: False for code in TOGGLEABLE_CODES}
    after = resolve_effective({**base_off, "shipments": True})
    assert after["shipments"] is True
    assert after["invoices"] is True
    assert after["quotations"] is True
    assert after["enquiries"] is True
    assert after["clients"] is True


def test_catalog_and_default_modules(client, module_tenants):
    token = _platform_login(client)
    r = client.get("/api/platform/modules", headers=_h(token, platform=True))
    assert r.status_code == 200, r.text
    body = r.json()
    codes = {m["code"] for m in body["modules"]}
    assert "clients" in codes
    assert "dashboard" in codes
    assert set(body["toggleable"]) == set(TOGGLEABLE_CODES)

    with SessionLocal() as db:
        mapping = get_modules_map(db, "t_moda")
    assert all(mapping[c] for c in TOGGLEABLE_CODES)


def test_set_modules_unknown_and_always_on(client, module_tenants):
    token = _platform_login(client)
    r = client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(token, platform=True),
        json={"modules": {"not_a_module": False}},
    )
    assert r.status_code == 422

    r = client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(token, platform=True),
        json={"modules": {"dashboard": False}},
    )
    assert r.status_code == 422
    assert "dashboard" in str(r.json()["detail"]).lower() or "always" in str(r.json()["detail"]).lower()


def test_disable_enquiries_soft_retention(client, module_tenants):
    token = _login(client, "moda")
    headers = _h(token, "moda")

    cr = client.post(
        "/api/clients",
        headers=headers,
        json={"clientName": "Mod Client", "email": "mc@x.com", "phone": "+1-555-0100"},
    )
    assert cr.status_code == 201, cr.text
    client_id = cr.json()["id"]

    enquiry_id = "enq_mod_soft"
    with SessionLocal() as db:
        from app.tenant_context import apply_rls_session

        apply_rls_session(db, "t_moda")
        db.add(
            Enquiry(
                id=enquiry_id,
                tenant_id="t_moda",
                client_id=client_id,
                status_code="New",
            )
        )
        db.commit()

    plat = _platform_login(client)
    ur = client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(plat, platform=True),
        json={"modules": {"enquiries": False}},
    )
    assert ur.status_code == 200, ur.text
    mods = ur.json()["modules"]
    assert mods["enquiries"] is False
    assert mods["quotations"] is False

    blocked = client.get(f"/api/enquiries/{enquiry_id}", headers=headers)
    assert blocked.status_code == 403
    assert "module_disabled:enquiries" in str(blocked.json()["detail"])

    with SessionLocal() as db:
        row = db.get(Enquiry, enquiry_id)
        assert row is not None
        assert row.tenant_id == "t_moda"

    ur2 = client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(plat, platform=True),
        json={"modules": {"enquiries": True}},
    )
    assert ur2.status_code == 200, ur2.text
    assert ur2.json()["modules"]["enquiries"] is True
    assert ur2.json()["modules"]["clients"] is True

    ok = client.get(f"/api/enquiries/{enquiry_id}", headers=headers)
    assert ok.status_code == 200, ok.text
    assert ok.json()["id"] == enquiry_id


def test_module_isolation_between_tenants(client, module_tenants):
    plat = _platform_login(client)
    r = client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(plat, platform=True),
        json={"modules": {"reports": False}},
    )
    assert r.status_code == 200, r.text

    token_a = _login(client, "moda")
    token_b = _login(client, "modb")

    a = client.get("/api/analytics/reports", headers=_h(token_a, "moda"))
    assert a.status_code == 403

    b = client.get("/api/analytics/reports", headers=_h(token_b, "modb"))
    assert b.status_code == 200, b.text


def test_auth_me_includes_enabled_modules(client, module_tenants):
    plat = _platform_login(client)
    client.patch(
        "/api/platform/tenants/t_moda",
        headers=_h(plat, platform=True),
        json={"modules": {"bulk_import": False}},
    )
    token = _login(client, "moda")
    me = client.get("/api/auth/me", headers=_h(token, "moda"))
    assert me.status_code == 200, me.text
    body = me.json()
    modules = body.get("enabledModules") or body.get("enabled_modules") or []
    assert "clients" in modules
    for code in ALWAYS_ON_CODES:
        assert code in modules
    assert "bulk_import" not in modules


def test_provision_defaults_all_enabled(client, module_tenants):
    plat = _platform_login(client)
    r = client.post(
        "/api/platform/tenants",
        headers=_h(plat, platform=True),
        json={
            "slug": "modnew",
            "name": "Mod New",
            "adminEmail": "admin@modnew.example",
            "adminName": "Admin",
            "plan": "growth",
        },
    )
    assert r.status_code == 201, r.text
    mods = r.json()["tenant"]["modules"]
    assert all(mods[c] for c in TOGGLEABLE_CODES)
    tid = r.json()["tenant"]["id"]
    with SessionLocal() as db:
        db.query(Tenant).filter(Tenant.id == tid).delete(synchronize_session=False)
        db.commit()
    cache_delete("crm:tenant:slug:modnew")
