"""Client portal — read-only shipments for logged-in portal users."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.shipment import _status_labels, shipment_to_public_dict
from app.database import get_db
from app.deps import PortalUser, require_module
from app.models import Shipment
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter(
    prefix="/portal/shipments",
    tags=["portal"],
    dependencies=[Depends(require_module("client_portal"))],
)


def _portal_tid(user: PortalUser) -> str:
    return getattr(user, "tenant_id", None) or get_current_tenant_id() or DEFAULT_TENANT_ID


@router.get("")
def list_my_shipments(user: PortalUser, db: Session = Depends(get_db)):
    tid = _portal_tid(user)
    rows = db.scalars(
        select(Shipment)
        .where(Shipment.client_id == user.client_id, Shipment.tenant_id == tid)
        .order_by(Shipment.updated_at.desc())
    ).all()
    labels = _status_labels(db)
    return [shipment_to_public_dict(s, status_labels=labels) for s in rows]


@router.get("/{tracking_public_id}")
def get_shipment_detail(tracking_public_id: str, user: PortalUser, db: Session = Depends(get_db)):
    tid = _portal_tid(user)
    s = db.scalars(
        select(Shipment).where(
            Shipment.tracking_public_id == tracking_public_id.strip(),
            Shipment.client_id == user.client_id,
            Shipment.tenant_id == tid,
        )
    ).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found")
    return shipment_to_public_dict(s, db=db)
