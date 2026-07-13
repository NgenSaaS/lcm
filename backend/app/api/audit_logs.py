"""Audit log query API (admin / management)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import AdminUser
from app.models import AuditLog

router = APIRouter()


@router.get("")
def list_audit_logs(
    _user: AdminUser,
    db: Session = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    entity_type: str | None = None,
    action: str | None = None,
):
    q = select(AuditLog)
    count_q = select(func.count()).select_from(AuditLog)
    if entity_type:
        q = q.where(AuditLog.entity_type == entity_type.strip())
        count_q = count_q.where(AuditLog.entity_type == entity_type.strip())
    if action:
        q = q.where(AuditLog.action == action.strip())
        count_q = count_q.where(AuditLog.action == action.strip())

    total = int(db.scalar(count_q) or 0)
    rows = db.scalars(q.order_by(desc(AuditLog.occurred_at)).limit(limit).offset(offset)).all()
    items = [
        {
            "id": r.id,
            "occurredAt": r.occurred_at.isoformat() if r.occurred_at else None,
            "actorUserId": r.actor_user_id,
            "actorEmail": r.actor_email,
            "action": r.action,
            "entityType": r.entity_type,
            "entityId": r.entity_id,
            "ipAddress": r.ip_address,
            "summary": r.summary,
            "changes": r.changes,
        }
        for r in rows
    ]
    return {"items": items, "total": total, "limit": limit, "offset": offset}
