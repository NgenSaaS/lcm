"""Unit tests for client CRUD helpers."""

import uuid

from app.crud import client as client_crud
from app.schemas.client import ClientWrite


def test_create_list_get_replace_delete(db_session):
    created, _ = client_crud.create_client(
        db_session,
        ClientWrite.model_validate(
            {
                "clientName": "Co",
                "email": "e@e.com",
                "phone": "+1",
            }
        ),
    )
    cid = created["id"]
    assert created.get("clientName") == "Co"

    rows = client_crud.list_clients(db_session)
    assert len(rows) == 1

    got = client_crud.get_client(db_session, cid)
    assert got is not None
    assert got.get("email") == "e@e.com"

    replaced = client_crud.replace_client(
        db_session,
        cid,
        ClientWrite.model_validate(
            {
                "clientName": "Co2",
                "email": "e@e.com",
                "phone": "+1",
            }
        ),
    )
    assert replaced and replaced.get("clientName") == "Co2"

    assert client_crud.delete_client(db_session, cid)
    assert client_crud.get_client(db_session, cid) is None


def test_create_with_explicit_id(db_session):
    cid = f"cust_{uuid.uuid4().hex[:8]}"
    row, _ = client_crud.create_client(
        db_session,
        ClientWrite.model_validate(
            {
                "id": cid,
                "clientName": "N",
                "email": "n@n.com",
                "phone": "1",
            }
        ),
    )
    assert row["id"] == cid
