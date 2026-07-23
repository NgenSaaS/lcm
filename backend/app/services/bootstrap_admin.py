"""Create or update the first staff admin account for production bootstrap."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.demo_image_urls import dicebear_user_avatar
from app.models import User
from app.security import hash_password


def bootstrap_admin_user(
    db: Session,
    *,
    email: str,
    name: str,
    password: str,
    is_super_user: bool = True,
) -> User:
    clean_email = str(email or "").strip().lower()
    clean_name = str(name or "").strip()
    plain = str(password or "")
    if not clean_email:
        raise ValueError("email is required")
    if not clean_name:
        raise ValueError("name is required")
    if len(plain) < 8:
        raise ValueError("password must be at least 8 characters")

    row = db.scalars(select(User).where(User.email == clean_email)).first()
    if row is None:
        row = User(
            id=f"u_bootstrap_{uuid.uuid4().hex[:16]}",
            email=clean_email,
            name=clean_name,
            role="admin",
            is_super_user=bool(is_super_user),
            avatar_url=dicebear_user_avatar(f"{clean_email}:{clean_name}"),
        )
        db.add(row)
    else:
        row.email = clean_email
        row.name = clean_name
        row.role = "admin"
        row.is_super_user = bool(is_super_user)
        if not row.avatar_url:
            row.avatar_url = dicebear_user_avatar(f"{clean_email}:{clean_name}")

    row.hashed_password = hash_password(plain)
    row.must_change_password = False
    row.password_changed_at = datetime.now(timezone.utc)
    row.client_id = None
    db.commit()
    db.refresh(row)
    return row
