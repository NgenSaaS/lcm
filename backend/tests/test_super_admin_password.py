"""Super admin accounts may reset passwords; regular admins may not."""
from __future__ import annotations

from app.security import hash_password
from app.models import User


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


def test_super_admin_can_reset_password(client, auth_headers, db_session):
    target = _staff(db_session, "u_target_sales", "target@test.com", "sales")
    boss = _staff(db_session, "u_target_boss", "boss@test.com", "boss")

    r = client.put(
        f"/api/users/{target.id}",
        headers=auth_headers,
        json={"password": "NewSecure99!"},
    )
    assert r.status_code == 200, r.text

    r_boss = client.put(
        f"/api/users/{boss.id}",
        headers=auth_headers,
        json={"password": "BossSecure99!"},
    )
    assert r_boss.status_code == 200, r_boss.text


def test_non_super_admin_cannot_reset_password(client, auth_headers, db_session):
    target = _staff(db_session, "u_target_sales2", "target2@test.com", "sales")
    plain_admin = _staff(db_session, "u_plain_admin", "plainadmin@test.com", "admin", is_super=False)

    r = client.put(
        f"/api/users/{target.id}",
        headers={"Authorization": f"Bearer {_login(client, plain_admin.email)}"},
        json={"password": "AnotherSecure99!"},
    )
    assert r.status_code == 403


def _login(client, email: str, password: str = "demo") -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return res.json()["access_token"]
