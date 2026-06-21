#!/usr/bin/env python3
"""CLI — curated report demo data (``rpt_*`` rows). Run from repo root:

  python backend/scripts/seed_report_demo_data.py
  python backend/scripts/seed_report_demo_data.py --force
  python backend/scripts/seed_report_demo_data.py --remove
  python backend/scripts/seed_report_demo_data.py --status

Docker (shared VPS):

  docker compose -f docker-compose.deploy.yml exec api python scripts/seed_report_demo_data.py
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app.database import SessionLocal  # noqa: E402
from app.report_demo_seed import (  # noqa: E402
    remove_report_demo_data,
    report_demo_status,
    seed_report_demo_data,
)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Seed curated CRM rows for management report demos (small volume, all report tabs)."
    )
    parser.add_argument("--force", action="store_true", help="Replace existing rpt_* rows")
    parser.add_argument("--remove", action="store_true", help="Delete all rpt_* demo rows")
    parser.add_argument("--status", action="store_true", help="Print whether report demo data is installed")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if args.status:
            print(json.dumps(report_demo_status(db), indent=2))
            return
        if args.remove:
            out = remove_report_demo_data(db)
            print("Removed report demo data (rpt_* rows).")
            print(json.dumps(out, indent=2))
            return

        out = seed_report_demo_data(db, replace=args.force)
        if not out.get("ok"):
            print(out.get("detail", "Nothing to do."))
            sys.exit(1)

        print("Report demo seed installed.")
        print(
            f"  {out['clients']} clients, {out['enquiries']} enquiries, "
            f"{out['quotations']} quotations, {out['invoices']} invoices"
        )
        print(f"  Sales/admin/boss users with pipeline rows: {out['salesUsersCovered']}")
        print()
        print("View in CRM:")
        print("  1. Log in as admin@demo.com or boss@demo.com (password: demo)")
        print("  2. Open Reports → choose preset “All time” or “Year to date”")
        print("  3. Walk all 8 tabs; use “Sales focus” to filter each demo rep")
        print("  4. Also try sales@demo.com, sales.apac@demo.com, pricing@demo.com (Pricing tab)")
        print()
        print(out.get("hint", ""))
    finally:
        db.close()


if __name__ == "__main__":
    main()
