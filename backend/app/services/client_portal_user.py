"""Auto-provision and sync client portal users when CRM clients are created or updated."""
from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Client, User
from app.security import hash_password
from app.services.portal_credentials import portal_generate_initial_password
from app.services.user_auth_cache import invalidate_user_auth_cache, set_user_auth_cache
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def _client_tenant_id(db: Session, client_id: str) -> str:
    cli = db.get(Client, client_id)
    if cli and cli.tenant_id:
        return str(cli.tenant_id)
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _portal_user_for_client(db: Session, client_id: str) -> User | None:
    return db.scalars(
        select(User).where(User.client_id == client_id, User.role == "client_portal")
    ).first()


def ensure_portal_user_for_client(
    db: Session,
    client_id: str,
    email: str,
    display_name: str,
) -> tuple[User, str | None]:
    """Create portal user if missing.

    Returns ``(user, initial_plain_password)``. Password is only set when a new
    user is created; otherwise the second value is ``None``.
    """
    existing = _portal_user_for_client(db, client_id)
    if existing:
        return existing, None

    tenant_id = _client_tenant_id(db, client_id)
    email_n = str(email).strip().lower()
    by_email = db.scalars(
        select(User).where(User.email == email_n, User.tenant_id == tenant_id)
    ).first()
    if by_email:
        # Never silently reassign an existing portal login to another client (tenant isolation).
        raise ValueError(f"A user with email {email_n} already exists")

    initial_plain = portal_generate_initial_password()
    uid = f"u_portal_{uuid.uuid4().hex[:12]}"
    row = User(
        id=uid,
        tenant_id=tenant_id,
        email=email_n,
        name=(display_name or email_n).strip() or email_n,
        role="client_portal",
        client_id=client_id,
        hashed_password=hash_password(initial_plain),
        must_change_password=True,
        password_changed_at=None,
    )
    db.add(row)
    return row, initial_plain


def sync_portal_user_for_client(
    db: Session,
    client_id: str,
    email: str,
    display_name: str,
) -> User:
    """Keep portal login email in sync with the CRM client record."""
    row = _portal_user_for_client(db, client_id)
    if not row:
        user, _ = ensure_portal_user_for_client(db, client_id, email, display_name)
        return user

    tenant_id = row.tenant_id or _client_tenant_id(db, client_id)
    email_n = str(email).strip().lower()
    if row.email != email_n:
        conflict = db.scalars(
            select(User).where(
                User.email == email_n, User.tenant_id == tenant_id, User.id != row.id
            )
        ).first()
        if conflict:
            raise ValueError(f"Cannot update portal email — {email_n} is already in use")
        row.email = email_n

    name = (display_name or email_n).strip()
    if name:
        row.name = name
    return row


def reset_portal_password_for_client(db: Session, client_id: str) -> str | None:
    """Reset portal password to a new random value; return plaintext once, or None if no user."""
    row = _portal_user_for_client(db, client_id)
    if not row:
        return None
    plain = portal_generate_initial_password()
    row.hashed_password = hash_password(plain)
    row.must_change_password = True
    row.password_changed_at = None
    invalidate_user_auth_cache(row.id)
    return plain


def refresh_portal_user_auth_cache(db: Session, client_id: str) -> None:
    row = _portal_user_for_client(db, client_id)
    if row is not None:
        set_user_auth_cache(row)


def invalidate_portal_user_auth_cache(db: Session, client_id: str) -> None:
    row = _portal_user_for_client(db, client_id)
    if row is not None:
        invalidate_user_auth_cache(row.id)


def delete_portal_user_for_client(db: Session, client_id: str) -> None:
    for row in db.scalars(select(User).where(User.client_id == client_id, User.role == "client_portal")).all():
        invalidate_user_auth_cache(row.id)
        db.delete(row)
