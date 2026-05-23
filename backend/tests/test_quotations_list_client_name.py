"""Quotations list includes denormalized clientName for table display."""
from __future__ import annotations

from app.crud import quotation as quotation_crud
from app.database import SessionLocal


def test_quotations_list_items_include_client_name(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "ListCo", "companyName": "List Co Ltd", "email": "listco@test.com", "phone": "+1"},
    )
    assert r.status_code == 201
    cid = r.json()["id"]
    r2 = client.post(
        "/api/quotations",
        headers=auth_headers,
        json={
            "clientId": cid,
            "quoteId": "Q-LIST-1",
            "status": "Draft",
            "items": [{"name": "Freight", "quantity": 1, "price": 10, "taxPercent": 0}],
        },
    )
    assert r2.status_code == 201

    with SessionLocal() as db:
        page = quotation_crud.list_quotations_page(db, limit=50, offset=0)
    match = [x for x in page["items"] if x.get("quoteId") == "Q-LIST-1"]
    assert len(match) == 1
    assert match[0].get("clientId") == cid
    assert match[0].get("clientName") == "List Co Ltd"
