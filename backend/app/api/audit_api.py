"""Tenant audit log listing."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import SettingsUser
from app.models.audit import AuditEvent
from app.services.entitlements import assert_feature
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


@router.get("/audit-events")
def list_audit_events(
    _user: SettingsUser,
    db: Session = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    assert_feature(db, "audit_log")
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    total = db.scalar(
        select(func.count()).select_from(AuditEvent).where(AuditEvent.tenant_id == tid)
    ) or 0
    rows = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.tenant_id == tid)
        .order_by(AuditEvent.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "id": r.id,
                "action": r.action,
                "actorUserId": r.actor_user_id,
                "resourceType": r.resource_type,
                "resourceId": r.resource_id,
                "ip": r.ip,
                "requestId": r.request_id,
                "metadata": r.metadata_json,
                "createdAt": r.created_at,
            }
            for r in rows
        ],
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "hasMore": offset + len(rows) < int(total),
    }
