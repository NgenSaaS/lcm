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


def _seed_quotation(db_session, qid: str, status: str = "Sent") -> str:
    _ensure_client(db_session)
    row = quotation_crud.create_quotation(
        db_session,
        QuotationWrite.model_validate(
            {
                "id": qid,
                "quoteId": "Q-1",
                "clientId": "c1",
                "status": status,
                "items": [{"name": "A", "quantity": 1, "price": 0, "taxPercent": 0}],
            }
        ),
    )
    tok = row.get("clientResponseToken") or ""
    assert tok
    return tok


def test_apply_respond_accept(db_session):
    qid = str(uuid.uuid4())
    tok = _seed_quotation(db_session, qid)

    ok, code, msg = _apply_respond(db_session, qid, tok, "accept")
    assert ok
    assert code == "Accepted"
    row = db_session.get(Quotation, qid)
    assert row is not None
    assert row.status_code == "Accepted"
    assert row.client_responded_at is not None
    assert not row.client_response_token


def test_apply_respond_idempotent_conflict(db_session):
    qid = str(uuid.uuid4())
    tok = _seed_quotation(db_session, qid)
    assert _apply_respond(db_session, qid, tok, "accept")[0]
    ok, code, _ = _apply_respond(db_session, qid, tok, "reject")
    assert not ok
    assert code in ("conflict", "not_found")


def test_apply_respond_bad_action(db_session):
    qid = str(uuid.uuid4())
    tok = _seed_quotation(db_session, qid)
    ok, code, _ = _apply_respond(db_session, qid, tok, "hold")
    assert not ok
    assert code == "bad_action"


def test_apply_respond_wrong_token_looks_like_missing(db_session):
    qid = str(uuid.uuid4())
    _seed_quotation(db_session, qid)
    ok, code, _ = _apply_respond(db_session, qid, "nope", "accept")
    assert not ok
    assert code == "not_found"
