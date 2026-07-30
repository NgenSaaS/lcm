"""Ensure a client_portal login with a known password for stakeholder demo recording.

Example (API container / venv):

  python scripts/ensure_demo_portal_user.py --slug alpha \\
    --email portal@alpha.demo --password 'Demo#Portal2026!'

Then:

  E2E_PORTAL_EMAIL=portal@alpha.demo
  E2E_PORTAL_PASSWORD=Demo#Portal2026!
"""
from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone

from sqlalchemy import select

from app.database import SessionLocal
from app.models import Client, Tenant, User
from app.security import hash_password
from app.services.user_auth_cache import invalidate_user_auth_cache, set_user_auth_cache
from app.tenant_context import clear_tenant_context, set_tenant_context


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--slug", default="alpha", help="Tenant slug (default: alpha)")
    p.add_argument("--email", default=None, help="Portal login email")
    p.add_argument("--password", default="Demo#Portal2026!", help="Fixed demo password")
    p.add_argument(
        "--client-id",
        default=None,
        help="Optional client id; defaults to first sample_* client for the tenant",
    )
    args = p.parse_args()
    email = (args.email or f"portal@{args.slug}.demo").strip().lower()
    password = args.password

    db = SessionLocal()
    try:
        tenant = db.scalar(select(Tenant).where(Tenant.slug == args.slug))
        if not tenant:
            print(f"Tenant slug={args.slug!r} not found", file=sys.stderr)
            return 1

        set_tenant_context(tenant_id=tenant.id, tenant_slug=tenant.slug, platform=False)

        client: Client | None = None
        if args.client_id:
            client = db.get(Client, args.client_id)
        if client is None:
            clients = list(
                db.scalars(
                    select(Client)
                    .where(Client.tenant_id == tenant.id)
                    .order_by(Client.id)
                    .limit(200)
                ).all()
            )
            sample = [
                c
                for c in clients
                if "sample_cli" in str(c.id).lower() and "bulk_cli" not in str(c.id).lower()
            ]
            client = sample[0] if sample else (clients[0] if clients else None)

        if client is None:
            print(f"No clients in tenant {args.slug!r}; seed CRM data first.", file=sys.stderr)
            return 1

        # Prefer updating the portal login already tied to this client (unique per tenant+client).
        user = db.scalars(
            select(User).where(
                User.tenant_id == tenant.id,
                User.role == "client_portal",
                User.client_id == client.id,
            )
        ).first()
        if user is None:
            user = db.scalars(
                select(User).where(User.tenant_id == tenant.id, User.email == email)
            ).first()
        if user is None:
            user = User(
                id=f"u_portal_demo_{args.slug}"[:36],
                tenant_id=tenant.id,
                email=email,
                name=f"{args.slug.title()} Portal Demo",
                role="client_portal",
                client_id=client.id,
            )
            db.add(user)
        else:
            # Re-point demo login to this client without violating unique portal-client constraint.
            existing_on_email = db.scalars(
                select(User).where(
                    User.tenant_id == tenant.id,
                    User.email == email,
                    User.id != user.id,
                )
            ).first()
            if existing_on_email and existing_on_email.role == "client_portal":
                user = existing_on_email

        user.email = email
        user.name = f"{args.slug.title()} Portal Demo"
        user.role = "client_portal"
        user.client_id = client.id
        user.hashed_password = hash_password(password)
        user.must_change_password = False
        user.password_changed_at = datetime.now(timezone.utc)
        db.commit()
        invalidate_user_auth_cache(user.id)
        set_user_auth_cache(user)

        print(f"OK portal user email={email} tenant={args.slug} client_id={client.id} user_id={user.id}")
        print(f"E2E_PORTAL_EMAIL={email}")
        print(f"E2E_PORTAL_PASSWORD={password}")
        return 0
    finally:
        clear_tenant_context()
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
