"""Self-serve GA P0–P3 unit/API tests."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import SessionLocal
from app.main import app
from app.models import Tenant
from app.models.self_serve import PendingSignup
from app.services.disposable_email import is_disposable_email
from app.services.entitlements import assert_tenant_writable, tenant_ttl_state
from app.services.tenant_provision import provision_tenant
from app.tenant_context import set_tenant_context


@pytest.fixture()
def db() -> Session:
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.mark.nodb
def test_disposable_email_blocklist():
    assert is_disposable_email("a@mailinator.com") is True
    assert is_disposable_email("ops@acme-forwarders.com") is False


def test_provision_sandbox_sets_mode_and_ttl(db: Session):
    slug = f"sbx{datetime.now(timezone.utc).strftime('%H%M%S%f')}"
    tenant, admin, password = provision_tenant(
        db,
        slug=slug,
        name="Sandbox Co",
        admin_email=f"admin@{slug}.test",
        mode="sandbox",
        created_via="self_serve",
        trial_days=14,
    )
    assert tenant.mode == "sandbox"
    assert tenant.created_via == "self_serve"
    assert tenant.expires_at is not None
    assert password
    assert admin.email.startswith("admin@")


def test_tenant_ttl_grace_and_expired(db: Session, monkeypatch: pytest.MonkeyPatch):
    slug = f"ttl{datetime.now(timezone.utc).strftime('%H%M%S%f')}"
    tenant, _, _ = provision_tenant(
        db,
        slug=slug,
        name="TTL Co",
        admin_email=f"a@{slug}.test",
        mode="sandbox",
        created_via="platform",
        trial_days=14,
    )
    monkeypatch.setattr(
        "app.services.entitlements.get_settings",
        lambda: type(
            "S",
            (),
            {
                "billing_enforce_subscriptions": True,
                "tenant_ttl_grace_hours": 24,
            },
        )(),
    )

    set_tenant_context(tenant_id=tenant.id)
    assert tenant_ttl_state(db, tenant.id) == "ok"

    tenant.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
    db.commit()
    assert tenant_ttl_state(db, tenant.id) == "grace"
    with pytest.raises(Exception) as ei:
        assert_tenant_writable(db, tenant.id)
    assert ei.value.status_code == 402

    tenant.expires_at = datetime.now(timezone.utc) - timedelta(hours=48)
    db.commit()
    assert tenant_ttl_state(db, tenant.id) == "expired"


def test_signup_kill_switch_503():
    client = TestClient(app)
    with patch("app.api.public_signup.get_settings") as gs:
        gs.return_value = type(
            "S",
            (),
            {
                "self_serve_signup_enabled": False,
                "rate_limit_signup": "100/minute",
                "rate_limit_audit_request": "100/minute",
            },
        )()
        r = client.post(
            "/api/public/signup",
            json={
                "companyName": "Acme",
                "slug": "acme-kill",
                "email": "a@acme.com",
                "tosAccepted": True,
            },
        )
    assert r.status_code == 503


def test_signup_verify_provisions(db: Session):
    import hashlib
    import secrets

    from app.crud.ids import new_id

    raw = secrets.token_urlsafe(32)
    slug = f"vf{datetime.now(timezone.utc).strftime('%H%M%S%f')}"
    row = PendingSignup(
        id=new_id(),
        email=f"boss@{slug}.example",
        company_name="Verify Co",
        slug=slug,
        admin_name="Boss",
        token_hash=hashlib.sha256(raw.encode()).hexdigest(),
        tos_accepted_at=datetime.now(timezone.utc),
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
    )
    db.add(row)
    db.commit()

    client = TestClient(app)
    with patch("app.api.public_signup.get_settings") as gs:
        settings = get_settings()
        settings.self_serve_signup_enabled = True
        gs.return_value = settings
        r = client.post("/api/public/signup/verify", json={"token": raw})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["slug"] == slug
    assert body["loginUrl"]
    assert body["temporaryPassword"]
    db.expire_all()
    tenant = db.query(Tenant).filter(Tenant.slug == slug).one()
    assert tenant.mode == "sandbox"


def test_audit_request_create():
    client = TestClient(app)
    with patch("app.api.public_signup.get_settings") as gs:
        settings = get_settings()
        settings.self_serve_signup_enabled = True
        gs.return_value = settings
        r = client.post(
            "/api/public/audit-requests",
            json={
                "companyName": "Diligence Ltd",
                "contactName": "Pat",
                "contactEmail": "pat@diligence.example",
                "ndaAccepted": True,
                "rfpDeadline": "2026-09-01",
            },
        )
    assert r.status_code == 201, r.text
    assert r.json()["id"]
