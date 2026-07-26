"""Demo seed must provision staff app users (all roles), not only client portal users."""
from __future__ import annotations

from sqlalchemy import delete, select

from app.database import SessionLocal
from app.crud import client as client_crud
from app.demo_seed import _clients, _ensure_staff_showcase_enquiries
from app.demo_users import commit_demo_staff_users
from app.schemas.client import ClientWrite
from app.seed_marshal import strip_to_model
from app.demo_users import DEMO_ALL_STAFF, DEMO_SEED_EXTRA_STAFF, DEMO_STAFF_USERS
from app.models import Client, User


def _delete_all_users() -> None:
    with SessionLocal() as db:
        db.execute(delete(User))
        db.commit()


def test_ensure_demo_staff_users_creates_all_roles_when_table_empty():
    _delete_all_users()
    with SessionLocal() as db:
        created = commit_demo_staff_users(db)
        assert created == len(DEMO_ALL_STAFF)
        roles = {r[0] for r in db.execute(select(User.role).where(User.role != "client_portal"))}
    assert roles == {"admin", "sales", "pricing", "boss"}


def test_ensure_demo_staff_users_realigns_master_admin_only():
    _delete_all_users()
    with SessionLocal() as db:
        commit_demo_staff_users(db)
        admin = db.get(User, "u_admin")
        assert admin is not None
        admin.name = "Custom Admin Name"
        admin.role = "sales"
        admin.is_platform_admin = False
        db.commit()
        created = commit_demo_staff_users(db)
        assert created == 0
        admin2 = db.get(User, "u_admin")
        # Master operator is always restored to platform-admin control-plane identity.
        assert admin2.name == "Praburaj R"
        assert admin2.role == "admin"
        assert admin2.email == "reachpraburaj@gmail.com"
        assert admin2.is_platform_admin is True


def test_commit_demo_staff_users_frees_email_when_portal_blocks_admin():
    _delete_all_users()
    with SessionLocal() as db:
        db.add(
            User(
                id="u_portal_admin_block",
                email="reachpraburaj@gmail.com",
                name="Wrong Portal",
                role="client_portal",
                client_id=None,
            )
        )
        db.commit()
        created = commit_demo_staff_users(db)
    assert created >= 1
    with SessionLocal() as db:
        admin = db.get(User, "u_admin")
        assert admin is not None
        assert admin.email == "reachpraburaj@gmail.com"


def test_demo_seed_backfill_creates_staff_when_only_portal_users_exist():
    """Regression: portal users existed but lifespan skipped staff because users table was non-empty."""
    _delete_all_users()
    with SessionLocal() as db:
        db.add(
            User(
                id="u_portal_only",
                email="portal-only@demo-logistics.example",
                name="Portal Only",
                role="client_portal",
                client_id=None,
            )
        )
        db.commit()
        created = commit_demo_staff_users(db)
    assert created == len(DEMO_ALL_STAFF)

    with SessionLocal() as db:
        emails = {u.email for u in db.scalars(select(User).where(User.role != "client_portal"))}
    assert "reachpraburaj@gmail.com" in emails
    assert "sales@demo.com" in emails
    assert "pricing@demo.com" in emails
    assert "pricing2@demo.com" in emails
    assert "boss@demo.com" in emails


def test_staff_showcase_enquiries_reference_demo_user_ids(client, auth_headers):
    with SessionLocal() as db:
        commit_demo_staff_users(db)
        for row in _clients():
            if db.get(Client, row.id):
                continue
            client_crud.create_client(
                db, strip_to_model({**row.data, "id": row.id}, ClientWrite)
            )
        inserted = _ensure_staff_showcase_enquiries(db)
        db.commit()
    assert inserted == 3 + len(DEMO_SEED_EXTRA_STAFF)

    r = client.get("/api/enquiries", headers=auth_headers)
    assert r.status_code == 200
    by_id = {e["id"]: e for e in r.json()["items"]}
    admin_row = by_id["sample_enq_admin_pipeline"]
    assert admin_row.get("assignedSalesUserId") == "u_admin"
    assert "u_pricing1" in (admin_row.get("assignedPricingUserIds") or [])

    p1_row = by_id["sample_enq_pricing1_queue"]
    assert p1_row.get("assignedPricingUserIds") == ["u_pricing1"]

    p2_row = by_id["sample_enq_pricing2_queue"]
    assert p2_row.get("assignedPricingUserIds") == ["u_pricing2"]

    apac = by_id["sample_enq_staff_u_sales_apac"]
    assert apac.get("assignedSalesUserId") == "u_sales_apac"
    pricing_apac = by_id["sample_enq_staff_u_pricing_apac"]
    assert pricing_apac.get("assignedPricingUserIds") == ["u_pricing_apac"]
