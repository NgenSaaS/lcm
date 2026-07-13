"""Auto-provision and sync client portal users when CRM clients are created or updated."""
from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User
from app.security import hash_password
from app.services.portal_credentials import generate_portal_initial_password
from app.services.user_auth_cache import invalidate_user_auth_cache, set_user_auth_cache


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
    """Create portal user if missing. Returns (user, initial_plain_password) when newly created."""
    existing = _portal_user_for_client(db, client_id)
    if existing:
        return existing, None

    email_n = str(email).strip().lower()
    by_email = db.scalars(select(User).where(User.email == email_n)).first()
    if by_email:
        if by_email.role == "client_portal":
            by_email.client_id = client_id
            name = (display_name or email_n).strip()
            if name:
                by_email.name = name
            return by_email, None
        raise ValueError(f"A user with email {email_n} already exists")

    initial_plain = generate_portal_initial_password()
    uid = f"u_portal_{uuid.uuid4().hex[:12]}"
    row = User(
        id=uid,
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

    email_n = str(email).strip().lower()
    if row.email != email_n:
        conflict = db.scalars(select(User).where(User.email == email_n, User.id != row.id)).first()
        if conflict:
            raise ValueError(f"Cannot update portal email — {email_n} is already in use")
        row.email = email_n

    name = (display_name or email_n).strip()
    if name:
        row.name = name
    return row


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
