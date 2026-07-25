"""Record security- and ops-sensitive audit events."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.audit import AuditEvent
from app.tenant_context import get_current_tenant_id

_log = logging.getLogger(__name__)


def record_audit(
    db: Session,
    *,
    action: str,
    actor_user_id: str | None = None,
    tenant_id: str | None = None,
    resource_type: str | None = None,
    resource_id: str | None = None,
    ip: str | None = None,
    request_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    commit: bool = False,
) -> AuditEvent | None:
    tid = tenant_id if tenant_id is not None else get_current_tenant_id()
    try:
        row = AuditEvent(
            id=new_id(),
            tenant_id=tid,
            actor_user_id=actor_user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            ip=ip,
            request_id=request_id,
            metadata_json=metadata,
        )
        db.add(row)
        if commit:
            db.commit()
            db.refresh(row)
        else:
            db.flush()
        return row
    except Exception:
        _log.warning("audit record failed action=%s", action, exc_info=True)
        return None


def audit_from_request(
    db: Session,
    request: Request | None,
    *,
    action: str,
    actor_user_id: str | None = None,
    tenant_id: str | None = None,
    resource_type: str | None = None,
    resource_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    commit: bool = False,
) -> AuditEvent | None:
    ip = None
    request_id = None
    if request is not None:
        ip = request.client.host if request.client else None
        request_id = request.headers.get("X-Request-ID")
        if tenant_id is None:
            t = getattr(request.state, "tenant", None)
            if t is not None:
                tenant_id = getattr(t, "id", None)
    return record_audit(
        db,
        action=action,
        actor_user_id=actor_user_id,
        tenant_id=tenant_id,
        resource_type=resource_type,
        resource_id=resource_id,
        ip=ip,
        request_id=request_id,
        metadata=metadata,
        commit=commit,
    )
