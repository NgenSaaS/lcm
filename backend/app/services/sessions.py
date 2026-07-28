"""Record and revoke user sessions (JWT jti tracking)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.identity import UserSession
from app.security import decode_token
from app.services.token_denylist import deny_jti


def record_session(
    db: Session,
    *,
    jti: str,
    user_id: str,
    tenant_id: str | None,
    request: Request | None = None,
) -> UserSession:
    ip = request.client.host if request and request.client else None
    ua = (request.headers.get("user-agent") or "")[:512] if request else None
    row = UserSession(
        id=new_id(),
        jti=jti,
        user_id=user_id,
        tenant_id=tenant_id,
        ip=ip,
        user_agent=ua,
    )
    db.add(row)
    db.flush()
    return row


def list_sessions(db: Session, user_id: str, *, limit: int = 50, offset: int = 0) -> list[UserSession]:
    """Return active sessions for the user (newest first), optionally paged."""
    return list(
        db.scalars(
            select(UserSession)
            .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
            .order_by(UserSession.created_at.desc())
            .offset(max(0, offset))
            .limit(max(1, limit))
        ).all()
    )


def count_sessions(db: Session, user_id: str) -> int:
    from sqlalchemy import func

    return (
        db.scalar(
            select(func.count()).select_from(UserSession).where(
                UserSession.user_id == user_id, UserSession.revoked_at.is_(None)
            )
        )
        or 0
    )


def revoke_session(db: Session, user_id: str, session_id: str) -> bool:
    row = db.get(UserSession, session_id)
    if not row or row.user_id != user_id:
        return False
    if row.revoked_at is None:
        row.revoked_at = datetime.now(timezone.utc)
        deny_jti(row.jti, None)
        db.flush()
    return True


def jti_from_token(token: str | None) -> str | None:
    if not token:
        return None
    payload = decode_token(token)
    if not payload:
        return None
    jti = payload.get("jti")
    return str(jti) if jti else None
