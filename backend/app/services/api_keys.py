"""API key hashing and lookup."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.api_product import ApiKey


def _hash_key(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def create_api_key(
    db: Session,
    *,
    tenant_id: str,
    name: str,
    scopes: list[str],
    created_by: str | None,
    expires_at: datetime | None = None,
) -> tuple[ApiKey, str]:
    raw = f"lcm_{secrets.token_urlsafe(32)}"
    row = ApiKey(
        id=new_id(),
        tenant_id=tenant_id,
        name=name.strip() or "API key",
        key_prefix=raw[:12],
        key_hash=_hash_key(raw),
        scopes=scopes or ["read"],
        expires_at=expires_at,
        created_by_user_id=created_by,
    )
    db.add(row)
    db.flush()
    return row, raw


def authenticate_api_key(db: Session, raw: str) -> ApiKey | None:
    raw = (raw or "").strip()
    if not raw.startswith("lcm_"):
        return None
    row = db.scalar(select(ApiKey).where(ApiKey.key_hash == _hash_key(raw)))
    if not row or row.revoked_at is not None:
        return None
    if row.expires_at and row.expires_at < datetime.now(timezone.utc):
        return None
    row.last_used_at = datetime.now(timezone.utc)
    db.flush()
    return row
