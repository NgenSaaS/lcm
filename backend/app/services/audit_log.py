"""Record immutable audit events (append-only)."""
from __future__ import annotations

from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog, User
from app.rate_limit import client_ip


def _ua(request: Request | None) -> str | None:
    if not request:
        return None
    ua = request.headers.get("user-agent")
    return str(ua)[:512] if ua else None


def record_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    actor: User | None = None,
    actor_email: str | None = None,
    summary: str | None = None,
    changes: dict[str, Any] | None = None,
    request: Request | None = None,
) -> None:
    row = AuditLog(
        actor_user_id=actor.id if actor else None,
        actor_email=(actor.email if actor else actor_email),
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        ip_address=client_ip(request) if request else None,
        user_agent=_ua(request),
        summary=summary,
        changes=changes,
    )
    db.add(row)


def audit_auth_event(
    db: Session,
    *,
    action: str,
    email: str,
    user: User | None = None,
    request: Request | None = None,
    summary: str | None = None,
) -> None:
    record_audit(
        db,
        action=action,
        entity_type="auth",
        entity_id=user.id if user else None,
        actor=user,
        actor_email=email,
        summary=summary or action,
        request=request,
    )
