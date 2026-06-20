#!/usr/bin/env python3
"""
Seed curated report-demo CRM rows (rpt_* ids) for management report walkthroughs.

  python backend/scripts/seed_report_demo_data.py
  python backend/scripts/seed_report_demo_data.py --force
  python backend/scripts/seed_report_demo_data.py --remove

Uses DATABASE_URL from the environment (Docker: run inside the api container).
Document numbering is read from Settings → Document numbering (ui_settings); use --conventions-file to override.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app.database import SessionLocal  # noqa: E402
from app.report_demo_seed import (  # noqa: E402
    remove_report_demo_data,
    seed_report_demo_data,
)
from app.seed_document_numbering import load_seed_document_numbering  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Seed report-specific demo data for Management Reports (all tabs, all demo users)"
    )
    parser.add_argument("--force", action="store_true", help="Replace existing rpt_* rows")
    parser.add_argument("--remove", action="store_true", help="Remove rpt_* rows only")
    parser.add_argument(
        "--conventions-file",
        metavar="PATH",
        help="Optional override JSON (default: Settings → Document numbering from ui_settings)",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if args.remove:
            out = remove_report_demo_data(db)
            print("Removed report demo data (rpt_* rows).")
            if not out.get("ok"):
                sys.exit(1)
            return

        conv, counters = load_seed_document_numbering(db, conventions_file=args.conventions_file)
        out = seed_report_demo_data(
            db,
            replace=args.force,
            code_conventions=conv,
            code_counters=counters,
        )
        if not out.get("ok"):
            print(out.get("detail", "Nothing to do."))
            if out.get("staffUsersCreated"):
                print(f"Ensured {out['staffUsersCreated']} demo staff user(s).")
            return

        print(
            "Seeded report demo data:",
            f"{out.get('clients', 0)} clients,",
            f"{out.get('enquiries', 0)} enquiries,",
            f"{out.get('quotations', 0)} quotations,",
            f"{out.get('invoices', 0)} invoices",
            f"({out.get('scenarios', 0)} scenarios).",
            f"Sales leaderboard covers {out.get('salesTeamUsersCovered', 0)} users;",
            f"pricing workload covers {out.get('pricingUsersCovered', 0)} pricing users.",
            "Open Management Reports with preset Year to date or Last 12 months.",
            "Re-seed: python backend/scripts/seed_report_demo_data.py --force",
        )
        if args.conventions_file or os.environ.get("DEMO_CODE_CONVENTIONS_FILE"):
            print("Document IDs follow --conventions-file override.")
        else:
            print("Document IDs follow Settings → Document numbering (ui_settings).")
    finally:
        db.close()


if __name__ == "__main__":
    main()
