def test_regular_admin_cannot_put_ui_settings(client, auth_headers, db_session):
    from app.models import User

    db_session.merge(
        User(
            id="u_test_sales",
            email="sales@test.com",
            name="Test Sales",
            role="sales",
            hashed_password=None,
        )
    )
    admin = User(
        id="u_plain_admin",
        email="plainadmin@test.com",
        name="Plain Admin",
        role="admin",
        is_super_user=False,
        hashed_password=None,
    )
    db_session.merge(admin)
    db_session.commit()

    login = client.post("/api/auth/login", json={"email": "plainadmin@test.com"})
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    r = client.put("/api/settings/ui", headers=headers, json={"sidebarCollapsed": False})
    assert r.status_code == 403


def test_super_admin_can_put_ui_settings(client, auth_headers, db_session):
    from app.models import User

    super_admin = User(
        id="u_super_admin",
        email="superadmin@test.com",
        name="Super Admin",
        role="admin",
        is_super_user=True,
        hashed_password=None,
    )
    db_session.merge(super_admin)
    db_session.commit()

    login = client.post("/api/auth/login", json={"email": "superadmin@test.com"})
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    r = client.put("/api/settings/ui", headers=headers, json={"sidebarCollapsed": True})
    assert r.status_code == 200, r.text
