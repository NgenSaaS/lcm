from sqlalchemy import delete, select

from app.config import get_settings
from app.demo_users import DEMO_ALL_STAFF
from app.main import _seed_demo_users
from app.models import User
from app.security import verify_password
from app.services.bootstrap_admin import bootstrap_admin_user


def _delete_demo_staff(db):
    ids = [u.id for u in DEMO_ALL_STAFF]
    db.execute(delete(User).where(User.id.in_(ids)))
    db.commit()


def test_demo_staff_seed_disabled_by_default(monkeypatch, db_session):
    _delete_demo_staff(db_session)
    monkeypatch.setenv("SEED_DEMO_STAFF_USERS", "false")
    get_settings.cache_clear()

    _seed_demo_users()

    rows = db_session.scalars(select(User).where(User.email.like("%@demo.com"))).all()
    assert rows == []


def test_demo_staff_seed_enabled(monkeypatch, db_session):
    _delete_demo_staff(db_session)
    monkeypatch.setenv("SEED_DEMO_STAFF_USERS", "true")
    get_settings.cache_clear()

    _seed_demo_users()

    rows = db_session.scalars(select(User).where(User.id.in_([u.id for u in DEMO_ALL_STAFF]))).all()
    assert len(rows) == len(DEMO_ALL_STAFF)


def test_demo_staff_login_absent_when_seed_disabled(monkeypatch, client, db_session):
    _delete_demo_staff(db_session)
    monkeypatch.setenv("SEED_DEMO_STAFF_USERS", "false")
    get_settings.cache_clear()

    res = client.post("/api/auth/login", json={"email": "admin@demo.com", "password": "demo"})

    assert res.status_code == 401


def test_bootstrap_admin_create_update_and_login(client, db_session):
    first = bootstrap_admin_user(
        db_session,
        email="owner@example.com",
        name="Owner One",
        password="first-password",
    )
    assert first.role == "admin"
    assert first.is_super_user is True
    assert first.hashed_password
    assert verify_password("first-password", first.hashed_password)

    second = bootstrap_admin_user(
        db_session,
        email="owner@example.com",
        name="Owner Two",
        password="second-password",
    )
    assert second.id == first.id
    assert second.name == "Owner Two"
    assert verify_password("second-password", second.hashed_password)

    bad = client.post("/api/auth/login", json={"email": "owner@example.com", "password": "first-password"})
    assert bad.status_code == 401

    good = client.post("/api/auth/login", json={"email": "owner@example.com", "password": "second-password"})
    assert good.status_code == 200, good.text
    assert good.json()["access_token"]



