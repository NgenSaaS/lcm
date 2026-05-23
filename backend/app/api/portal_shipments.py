"""Client portal — read-only shipments for logged-in portal users."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.shipment import _status_labels, shipment_to_public_dict
from app.database import get_db
from app.deps import PortalUser
from app.models import Shipment

router = APIRouter(prefix="/portal/shipments", tags=["portal"])


@router.get("")
def list_my_shipments(user: PortalUser, db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Shipment).where(Shipment.client_id == user.client_id).order_by(Shipment.updated_at.desc())
    ).all()
    labels = _status_labels(db)
    return [shipment_to_public_dict(s, status_labels=labels) for s in rows]


@router.get("/{tracking_public_id}")
def get_shipment_detail(tracking_public_id: str, user: PortalUser, db: Session = Depends(get_db)):
    s = db.scalars(
        select(Shipment).where(
            Shipment.tracking_public_id == tracking_public_id.strip(),
            Shipment.client_id == user.client_id,
        )
    ).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found")
    return shipment_to_public_dict(s, db=db)
