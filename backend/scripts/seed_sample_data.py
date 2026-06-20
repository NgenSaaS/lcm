#!/usr/bin/env python3
"""CLI wrapper for app.demo_seed — run from repo: python backend/scripts/seed_sample_data.py [--force]"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app.database import SessionLocal  # noqa: E402
from app.demo_seed import seed_demo_data  # noqa: E402
from app.seed_document_numbering import load_seed_document_numbering  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed sample CRM data")
    parser.add_argument("--force", action="store_true", help="Remove previous sample_* rows and re-insert")
    parser.add_argument(
        "--conventions-file",
        metavar="PATH",
        help="Optional override JSON (default: Settings → Document numbering from ui_settings)",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        conv, counters = load_seed_document_numbering(db, conventions_file=args.conventions_file)
        out = seed_demo_data(db, replace=args.force, code_conventions=conv, code_counters=counters)
        if not out.get("ok"):
            print(out.get("detail", "Nothing to do."))
            return
        from app.demo_seed import BULK_COUNT

        numbering_note = (
            "Document IDs follow Settings → Document numbering (ui_settings)."
            if not args.conventions_file and not os.environ.get("DEMO_CODE_CONVENTIONS_FILE")
            else "Document IDs follow --conventions-file override."
        )
        print(
            f"Seeded CRM demo data: curated sample_* rows plus {BULK_COUNT} bulk_* rows per entity",
            "(clients, enquiries, quotations, invoices — 4000+ records),",
            "with work spread across 13 demo app users (5 default + 8 regional/role extras).",
            "Each extra staff user has a sample_enq_staff_* enquiry; bulk rows rotate assignees.",
            "Client logo URLs + template branding logos (DiceBear), settings.",
            numbering_note,
            "Log in as admin@demo.com, sales.apac@demo.com, pricing.emea@demo.com, etc. (password: demo).",
            "Re-seed after version bump: python backend/scripts/seed_sample_data.py --force",
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
