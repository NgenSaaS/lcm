"""
Pytest configuration. Requires PostgreSQL (default: logistics_test on localhost:5432).

  createdb -U logistics logistics_test   # once

Or use the same DB as Docker: DATABASE_URL=postgresql+psycopg://logistics:logistics@localhost:5432/logistics
"""
from __future__ import annotations

import os

# Must run before importing application modules that read settings/engine.
os.environ.setdefault("TESTING", "true")
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://logistics:logistics@127.0.0.1:5432/logistics_test",
)
os.environ.setdefault("JWT_SECRET", "pytest-jwt-secret-key-min-32-chars-long!!")
# Force email-only login in tests regardless of caller shell (password optional on seeded users).
os.environ["AUTH_ALLOW_EMAIL_ONLY"] = "true"
os.environ.setdefault("REDIS_URL", "redis://127.0.0.1:6379/15")
os.environ.setdefault("CORS_ORIGINS", "http://testserver")
os.environ.setdefault("BREVO_API_KEY", "test-brevo-key")
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
# Invoice/BL PDFs: default to auto (WeasyPrint when available, else Story) unless the suite sets PDF_ENGINE.
os.environ.setdefault("PDF_ENGINE", "auto")

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings

get_settings.cache_clear()

from app.database import Base, engine, get_db, SessionLocal  # noqa: E402
from app.bootstrap_db import bootstrap, drop_views  # noqa: E402
from app.main import app  # noqa: E402
from app.demo_image_urls import dicebear_user_avatar  # noqa: E402
from app.models import User  # noqa: E402
from app.models import PendingSignup, AuditRequest  # noqa: E402 — register metadata
from app import redis_cache  # noqa: E402
from app.services.tenant_provision import ensure_default_tenant  # noqa: E402
from app.tenant_context import DEFAULT_TENANT_ID  # noqa: E402

# Cached PG reachability — unit tests marked ``nodb`` run without Postgres.
_DB_AVAILABLE: bool | None = None
_DB_SKIP_REASON = ""


def _probe_db() -> bool:
    global _DB_AVAILABLE, _DB_SKIP_REASON
    if _DB_AVAILABLE is not None:
        return _DB_AVAILABLE
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        _DB_AVAILABLE = True
    except Exception as e:
        _DB_AVAILABLE = False
        _DB_SKIP_REASON = f"PostgreSQL not reachable ({e}). Set DATABASE_URL or start Docker postgres."
    return _DB_AVAILABLE


def pytest_configure(config):
    config.addinivalue_line("markers", "nodb: pure unit test; does not require PostgreSQL")


def pytest_collection_modifyitems(config, items):
    global _DB_AVAILABLE
    need_db = [i for i in items if not any(m.name == "nodb" for m in i.iter_markers())]
    if not need_db:
        # Unit-only session: skip Postgres probe (avoids long connect timeouts).
        _DB_AVAILABLE = False
        return
    if _probe_db():
        return
    skip = pytest.mark.skip(reason=_DB_SKIP_REASON or "PostgreSQL not reachable")
    for item in need_db:
        item.add_marker(skip)


@pytest.fixture(scope="session")
def check_db():
    """True when Postgres is up; False when the whole session is nodb-only."""
    if _DB_AVAILABLE is False:
        return False
    if _probe_db():
        return True
    pytest.skip(_DB_SKIP_REASON or "PostgreSQL not reachable")


@pytest.fixture(scope="session", autouse=True)
def prepare_schema(check_db):
    if not check_db:
        yield
        return
    with engine.begin() as conn:
        try:
            drop_views(conn)
        except Exception:
            pass
    with engine.begin() as conn:
        for mv in (
            "mv_rpt_clients",
            "mv_rpt_invoices",
            "mv_rpt_quotations",
            "mv_rpt_enquiries",
        ):
            conn.execute(text(f"DROP MATERIALIZED VIEW IF EXISTS {mv}"))
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    bootstrap(engine)
    from app.services.report_views import ensure_report_materialized_views

    ensure_report_materialized_views(engine)
    # Multi-tenancy: the default workspace must exist so Host/X-Tenant-Slug
    # resolution succeeds for the seeded test users (tenant_id = DEFAULT_TENANT_ID).
    with SessionLocal() as db:
        ensure_default_tenant(db)
        from app.services.billing_seed import ensure_tenant_billing

        ensure_tenant_billing(db, DEFAULT_TENANT_ID, plan_code="growth", status="active")
        db.commit()
    yield
    # Optional: leave schema for inspection; next run drops again


@pytest.fixture(autouse=True)
def ensure_staff_seed_users(prepare_schema, check_db):
    """Re-merge staff users before every test — per-test TRUNCATE can remove rows via FK/CASCADE."""
    if not check_db:
        yield
        return
    with SessionLocal() as db:
        db.execute(text("DELETE FROM users WHERE id IN ('u_test_admin', 'u_test_sales')"))
        db.commit()
        db.merge(
            User(
                id="u_test_admin",
                tenant_id=DEFAULT_TENANT_ID,
                email="admin@test.com",
                name="Test Admin",
                role="admin",
                is_super_user=True,
                hashed_password=None,
                avatar_url=dicebear_user_avatar("admin@test.com:Test Admin"),
            )
        )
        db.merge(
            User(
                id="u_test_sales",
                tenant_id=DEFAULT_TENANT_ID,
                email="sales@test.com",
                name="Test Sales",
                role="sales",
                hashed_password=None,
                avatar_url=dicebear_user_avatar("sales@test.com:Test Sales"),
            )
        )
        db.commit()
    yield


@pytest.fixture(autouse=True)
def clean_entity_tables(ensure_staff_seed_users, check_db):
    yield
    if not check_db:
        return
    with SessionLocal() as db:
        # ``users.client_id`` references ``clients``; clear before truncating CRM parents.
        db.execute(text("UPDATE users SET client_id = NULL"))
        db.execute(
            text(
                "TRUNCATE TABLE enquiry_pricing_quotes, enquiry_line_item_pricing_users, "
                "enquiry_line_items, enquiry_cargo_lines, enquiry_pricing_users, enquiry_service_tags, "
                "quotation_items, shipments, invoice_items, invoices, quotations, enquiries, clients, "
                "bulk_import_jobs, email_templates "
                "RESTART IDENTITY CASCADE"
            )
        )
        db.commit()
        # Keep per-tenant settings rows (do not truncate); recreate if missing and
        # clear secrets that demo-seed / prior tests may have written.
        from app.models import BrevoSettings
        from app.services.tenant_provision import ensure_tenant_settings

        ensure_tenant_settings(db, DEFAULT_TENANT_ID, name="Default Workspace")
        brevo = db.get(BrevoSettings, DEFAULT_TENANT_ID)
        if brevo is not None:
            brevo.api_key = None
            brevo.sender_email = None
            brevo.sender_name = None
            brevo.reply_to_email = None
            brevo.organization_name = None
        db.commit()


@pytest.fixture(autouse=True)
def fake_redis(monkeypatch):
    import fakeredis

    fake = fakeredis.FakeRedis(decode_responses=True)
    monkeypatch.setattr(redis_cache, "_client", fake)


@pytest.fixture
def client() -> TestClient:
    with TestClient(app, raise_server_exceptions=True) as c:
        # Dev/test tenant resolution: default workspace unless a test overrides
        # the header per-request (see test_multitenancy).
        c.headers.update({"X-Tenant-Slug": "default"})
        yield c


@pytest.fixture
def auth_token(client: TestClient) -> str:
    r = client.post("/api/auth/login", json={"email": "admin@test.com"})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture
def auth_headers(auth_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {auth_token}"}


def list_items(response) -> list:
    """Extract rows from a list API response (paginated page or legacy array)."""
    data = response.json()
    if isinstance(data, list):
        return data
    return data.get("items") or []


@pytest.fixture
def db_session() -> Session:
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()
