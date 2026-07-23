"""Bootstrap or rotate the first production admin account.

Usage:
  python scripts/bootstrap_admin.py --email admin@example.com --name "Admin User"
  BOOTSTRAP_ADMIN_PASSWORD='strong-password' python scripts/bootstrap_admin.py --email admin@example.com --name "Admin User"
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.services.bootstrap_admin import bootstrap_admin_user


def _password_from_args(value: str | None) -> str:
    if value:
        return value
    env_value = os.getenv("BOOTSTRAP_ADMIN_PASSWORD")
    if env_value:
        return env_value
    return getpass.getpass("Admin password: ")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create or update a production admin account.")
    parser.add_argument("--email", required=True, help="Admin email address")
    parser.add_argument("--name", required=True, help="Admin display name")
    parser.add_argument("--password", help="Admin password; prefer BOOTSTRAP_ADMIN_PASSWORD or prompt")
    parser.add_argument(
        "--super-user",
        action="store_true",
        default=True,
        help="Grant super-admin settings/password-reset rights (default)",
    )
    args = parser.parse_args(argv)

    password = _password_from_args(args.password)
    try:
        with SessionLocal() as db:
            user = bootstrap_admin_user(
                db,
                email=args.email,
                name=args.name,
                password=password,
                is_super_user=args.super_user,
            )
    except Exception as exc:  # pragma: no cover - CLI formatting only
        print(f"Bootstrap admin failed: {exc}", file=sys.stderr)
        return 1

    print(f"Admin account ready: {user.email} ({user.id})")
    return 0


if __name__ == "__main__":  # pragma: no cover - CLI entrypoint
    raise SystemExit(main())


