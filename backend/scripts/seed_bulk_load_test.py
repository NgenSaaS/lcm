#!/usr/bin/env python3
"""
Seed ~100k CRM rows for load testing (DEMO_BULK_COUNT bulk rows per entity type).

  python backend/scripts/seed_bulk_load_test.py --force
  DEMO_BULK_COUNT=30000 python backend/scripts/seed_bulk_load_test.py --force

Uses DATABASE_URL / DATABASE_DIRECT_URL from the environment (Docker: run inside api container).
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

DEFAULT_BULK = 25_000


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed large bulk demo dataset for load tests")
    parser.add_argument("--force", action="store_true", help="Replace existing demo data")
    parser.add_argument(
        "--bulk-count",
        type=int,
        default=int(os.environ.get("DEMO_BULK_COUNT", str(DEFAULT_BULK))),
        help=f"Bulk rows per entity (default {DEFAULT_BULK})",
    )
    args = parser.parse_args()
    os.environ["DEMO_BULK_COUNT"] = str(args.bulk_count)

    from app.database import SessionLocal
    from app.demo_seed import BULK_COUNT, seed_demo_data
    from app.seed_document_numbering import load_seed_document_numbering

    t0 = time.perf_counter()
    db = SessionLocal()
    try:
        conv, counters = load_seed_document_numbering(db)
        out = seed_demo_data(db, replace=args.force, code_conventions=conv, code_counters=counters)
        if not out.get("ok"):
            print(out.get("detail", "Seed skipped or failed."))
            sys.exit(1)
        elapsed = time.perf_counter() - t0
        total = BULK_COUNT * 4
        print(
            f"Seeded bulk demo: BULK_COUNT={BULK_COUNT} per entity "
            f"({total:,}+ rows across clients/enquiries/quotations/invoices) in {elapsed:.1f}s"
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
