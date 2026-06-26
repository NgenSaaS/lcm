"""Bulk import API — super admin only."""
from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook


def _workbook(headers: list[str], rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_plain_admin_denied_bulk_import(client, db_session):
    from app.models import User

    db_session.merge(
        User(
            id="u_plain_admin",
            email="plainadmin@test.com",
            name="Plain Admin",
            role="admin",
            is_super_user=False,
            hashed_password=None,
        )
    )
    db_session.commit()
    login = client.post("/api/auth/login", json={"email": "plainadmin@test.com"})
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    r = client.get("/api/import-jobs/templates/clients", headers=headers)
    assert r.status_code == 403

    data = _workbook(["clientName", "email", "phone"], [["X", "x@test.com", "+1"]])
    up = client.post(
        "/api/import-jobs/upload",
        headers=headers,
        params={"entityType": "clients"},
        files={
            "file": (
                "clients.xlsx",
                data,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 403
