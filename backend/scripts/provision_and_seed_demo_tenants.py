#!/usr/bin/env python3
"""
Provision three verification tenants (alpha / bravo / charlie) and seed each with
full demo CRM data (namespaced sample_*/bulk_* ids + per-tenant staff).

  python backend/scripts/provision_and_seed_demo_tenants.py
  python backend/scripts/provision_and_seed_demo_tenants.py --force

  docker compose exec api python scripts/provision_and_seed_demo_tenants.py

Env:
  DEMO_TENANT_ADMIN_PASSWORD  shared admin password (default Demo#Verify2026!)
  DEMO_BULK_COUNT             bulk rows per entity (default 75 for demo speed)
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

DEFAULT_ADMIN_PASSWORD = "Demo#Verify2026!"
DEFAULT_BULK = 75

DEMO_TENANTS: tuple[tuple[str, str, str], ...] = (
    ("alpha", "Alpha Freight Demo", "admin@alpha.demo"),
    ("bravo", "Bravo Logistics Demo", "admin@bravo.demo"),
    ("charlie", "Charlie Shipping Demo", "admin@charlie.demo"),
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Provision and seed alpha/bravo/charlie demo tenants")
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-seed and reset admin password when the tenant already exists",
    )
    parser.add_argument(
        "--bulk-count",
        type=int,
        default=int(os.environ.get("DEMO_BULK_COUNT", str(DEFAULT_BULK))),
        help=f"Bulk rows per entity (default {DEFAULT_BULK})",
    )
    args = parser.parse_args()
    os.environ["DEMO_BULK_COUNT"] = str(max(0, args.bulk_count))

    password = (os.environ.get("DEMO_TENANT_ADMIN_PASSWORD") or DEFAULT_ADMIN_PASSWORD).strip()
    if not password:
        password = DEFAULT_ADMIN_PASSWORD

    from sqlalchemy import select

    from app.database import SessionLocal
    from app.demo_seed import BULK_COUNT, seed_demo_data
    from app.models import Tenant, User
    from app.security import hash_password
    from app.services.tenant_provision import ensure_default_tenant, provision_tenant
    from app.tenant_context import (
        apply_rls_session,
        clear_tenant_context,
        set_tenant_context,
    )

    db = SessionLocal()
    rows_out: list[dict[str, str]] = []
    try:
        ensure_default_tenant(db)

        for slug, name, admin_email in DEMO_TENANTS:
            existing = db.scalars(select(Tenant).where(Tenant.slug == slug)).first()
            created = False
            if existing is None:
                tenant, admin, _ = provision_tenant(
                    db,
                    slug=slug,
                    name=name,
                    admin_email=admin_email,
                    admin_name=f"{name} Admin",
                    admin_password=password,
                    plan="growth",
                )
                admin.must_change_password = False
                db.commit()
                created = True
            else:
                tenant = existing
                if not args.force:
                    print(
                        f"[{slug}] tenant already exists ({tenant.id}); "
                        "skip (pass --force to re-seed / reset password)"
                    )
                    rows_out.append(
                        {
                            "slug": slug,
                            "tenant_id": tenant.id,
                            "admin_email": admin_email,
                            "password": password,
                            "status": "skipped",
                        }
                    )
                    continue
                admin = db.scalars(
                    select(User).where(
                        User.tenant_id == tenant.id,
                        User.email == admin_email.strip().lower(),
                    )
                ).first()
                if admin is None:
                    admin = db.scalars(
                        select(User).where(
                            User.tenant_id == tenant.id,
                            User.role == "admin",
                            User.is_super_user.is_(True),
                        )
                    ).first()
                if admin is not None:
                    admin.email = admin_email.strip().lower()
                    admin.hashed_password = hash_password(password)
                    admin.must_change_password = False
                    db.commit()

            clear_tenant_context()
            set_tenant_context(tenant_id=tenant.id, tenant_slug=tenant.slug, platform=False)
            try:
                apply_rls_session(db, tenant.id)
            except Exception:
                pass

            print(f"[{slug}] seeding demo data (BULK_COUNT={BULK_COUNT}, replace=True)…")
            out = seed_demo_data(db, replace=True)
            status = "created+seeded" if created else "re-seeded"
            if not out.get("ok") and out.get("installed"):
                status = f"{status} (already marked installed)"
            print(f"[{slug}] seed result: ok={out.get('ok')} detail={out.get('detail', 'ok')}")

            rows_out.append(
                {
                    "slug": slug,
                    "tenant_id": tenant.id,
                    "admin_email": admin_email,
                    "password": password,
                    "status": status,
                }
            )

        clear_tenant_context()
    finally:
        db.close()

    print()
    print(f"{'slug':<10} {'tenant_id':<28} {'admin_email':<24} {'password':<20} status")
    print("-" * 100)
    for r in rows_out:
        print(
            f"{r['slug']:<10} {r['tenant_id']:<28} {r['admin_email']:<24} "
            f"{r['password']:<20} {r['status']}"
        )
    print()
    print("Login hint: open the CRM with X-Tenant-Slug: <slug> (or https://<slug>.<ROOT_DOMAIN>).")
    print(f"Staff after seed: sales@{{slug}}.demo, pricing@{{slug}}.demo, boss@{{slug}}.demo (password: demo).")
    print(f"Bulk rows per entity: {BULK_COUNT}")


if __name__ == "__main__":
    main()
