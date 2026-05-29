"""Primary super admin is the only account that may reset passwords."""
from __future__ import annotations

from app.config import get_settings
from app.models import User
from app.security import hash_password


def _staff(db, uid: str, email: str, role: str, *, is_super: bool = False) -> User:
    row = User(
        id=uid,
        email=email,
        name=email.split("@")[0],
        role=role,
        hashed_password=hash_password("demo"),
        is_super_user=is_super,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def test_only_first_super_admin_can_reset_password(client, auth_headers, db_session, monkeypatch):
    monkeypatch.setenv("FIRST_SUPER_ADMIN_USER_ID", "u_test_admin")
    get_settings.cache_clear()

    target = _staff(db_session, "u_target_sales", "target@test.com", "sales")

    other_admin = _staff(db_session, "u_other_admin", "other@test.com", "admin", is_super=True)

    r = client.put(
        f"/api/users/{target.id}",
        headers=auth_headers,
        json={"password": "NewSecure99"},
    )
    assert r.status_code == 200

    r2 = client.put(
        f"/api/users/{target.id}",
        headers={"Authorization": f"Bearer {_login(client, other_admin.email)}"},
        json={"password": "AnotherSecure99"},
    )
    assert r2.status_code == 403


def _login(client, email: str, password: str = "demo") -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return res.json()["access_token"]
