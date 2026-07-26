"""Admin — list and manually update shipments."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import shipment as shipment_crud
from app.database import get_db
from app.deps import AdminUser, require_module
from app.schemas.shipment import ShipmentPatch

router = APIRouter(
    prefix="/shipments",
    tags=["shipments"],
    dependencies=[Depends(require_module("shipments"))],
)


@router.get("")
def list_shipments_admin(
    _admin: AdminUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: shipment_crud.list_shipments_admin_page(
            db, limit=limit, offset=offset, cursor=cursor
        )
    )


@router.patch("/{shipment_id}")
def patch_shipment_admin(
    shipment_id: str, body: ShipmentPatch, _admin: AdminUser, db: Session = Depends(get_db)
):
    try:
        out = shipment_crud.patch_shipment(db, shipment_id, body)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found")
    return out
