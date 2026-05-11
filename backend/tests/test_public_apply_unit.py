"""Unit tests for public quotation respond logic (no HTTP)."""

import uuid
from datetime import datetime, timezone

from app.api.public import _apply_respond
from app.crud import quotation as quotation_crud
from app.models import Client, Quotation
from app.schemas.quotation import QuotationWrite


def _ensure_client(db_session) -> None:
    if db_session.get(Client, "c1"):
        return
    now = datetime.now(timezone.utc)
    db_session.add(
        Client(
            id="c1",
            client_name="T",
            email="t@t.com",
            phone="1",
            created_at=now,
            updated_at=now,
        )
    )
    db_session.commit()


def _seed_quotation(db_session, qid: str, tok: str, status: str = "Sent") -> None:
    _ensure_client(db_session)
    quotation_crud.create_quotation(
        db_session,
        QuotationWrite.model_validate(
            {
                "id": qid,
                "quoteId": "Q-1",
                "clientId": "c1",
                "status": status,
                "clientResponseToken": tok,
                "items": [{"name": "A", "quantity": 1, "price": 0, "taxPercent": 0}],
            }
        ),
    )


def test_apply_respond_accept(db_session):
    qid = str(uuid.uuid4())
    tok = "secret-token"
    _seed_quotation(db_session, qid, tok)

    ok, code, msg = _apply_respond(db_session, qid, tok, "accept")
    assert ok
    assert code == "Accepted"
    row = db_session.get(Quotation, qid)
    assert row is not None
    assert row.status_code == "Accepted"
    assert row.client_responded_at is not None


def test_apply_respond_idempotent_conflict(db_session):
    qid = str(uuid.uuid4())
    _seed_quotation(db_session, qid, "t2")
    assert _apply_respond(db_session, qid, "t2", "accept")[0]
    ok, code, _ = _apply_respond(db_session, qid, "t2", "reject")
    assert not ok
    assert code == "conflict"


def test_apply_respond_bad_action(db_session):
    qid = str(uuid.uuid4())
    _seed_quotation(db_session, qid, "x")
    ok, code, _ = _apply_respond(db_session, qid, "x", "hold")
    assert not ok
    assert code == "bad_action"
