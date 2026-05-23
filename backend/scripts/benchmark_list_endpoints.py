#!/usr/bin/env python3
"""
Time CRM list endpoints (direct DB/crud — no HTTP).

  python backend/scripts/benchmark_list_endpoints.py

Requires Postgres with demo data (optional; empty DB still runs).
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app.crud import client as client_crud  # noqa: E402
from app.crud import enquiry as enquiry_crud  # noqa: E402
from app.crud import invoice as invoice_crud  # noqa: E402
from app.crud import quotation as quotation_crud  # noqa: E402
from app.crud import shipment as shipment_crud  # noqa: E402
from app.crud.pagination import DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import User  # noqa: E402
from sqlalchemy import func, select  # noqa: E402


def _bench(label: str, fn) -> float:
    db = SessionLocal()
    try:
        t0 = time.perf_counter()
        fn(db)
        ms = (time.perf_counter() - t0) * 1000
        print(f"{label:42} {ms:8.1f} ms")
        return ms
    finally:
        db.close()


def main() -> None:
    print(f"List benchmark (limit={DEFAULT_LIST_LIMIT}, max={MAX_LIST_LIMIT})\n")

    _bench("Clients (paginated view)", lambda db: client_crud.list_clients_page(db, limit=DEFAULT_LIST_LIMIT, offset=0))
    _bench("Enquiries (paginated view)", lambda db: enquiry_crud.list_enquiries_page(db, limit=DEFAULT_LIST_LIMIT, offset=0))
    _bench("Quotations (paginated view)", lambda db: quotation_crud.list_quotations_page(db, limit=DEFAULT_LIST_LIMIT, offset=0))
    _bench("Invoices (paginated view)", lambda db: invoice_crud.list_invoices_page(db, limit=DEFAULT_LIST_LIMIT, offset=0))
    _bench("Shipments (paginated JOIN)", lambda db: shipment_crud.list_shipments_admin_page(db, limit=DEFAULT_LIST_LIMIT, offset=0))
    _bench("Shipments (max page 500)", lambda db: shipment_crud.list_shipments_admin_page(db, limit=MAX_LIST_LIMIT, offset=0))

    def _users_app(db):
        db.scalars(
            select(User).where(User.role != "client_portal").order_by(User.email).limit(500)
        ).all()

    def _users_client(db):
        db.scalars(
            select(User).where(User.role == "client_portal").order_by(User.email).limit(500)
        ).all()

    _bench("Users app (up to 500 rows)", _users_app)
    _bench("Users client portal (up to 500)", _users_client)

    db = SessionLocal()
    try:
        ship_total = shipment_crud.count_shipments(db)
        cli_total = client_crud.count_clients(db)
        print(f"\nRow counts: shipments={ship_total}, clients={cli_total}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
