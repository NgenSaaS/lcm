"""Activation / engagement analytics events."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.privacy_growth import AnalyticsEvent
from app.tenant_context import get_current_tenant_id


def track_event(
    db: Session,
    event: str,
    *,
    tenant_id: str | None = None,
    user_id: str | None = None,
    properties: dict[str, Any] | None = None,
    commit: bool = False,
) -> None:
    tid = tenant_id if tenant_id is not None else get_current_tenant_id()
    db.add(
        AnalyticsEvent(
            id=new_id(),
            tenant_id=tid,
            event=event,
            user_id=user_id,
            properties=properties,
        )
    )
    if commit:
        db.commit()
    else:
        db.flush()
