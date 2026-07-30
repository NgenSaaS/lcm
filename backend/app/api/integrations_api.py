"""Carrier tracking + notification enqueue APIs (Stage 3 parity)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.crud import shipment as shipment_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.models.lookups import LkShipmentTrackingStatus
from app.models.shipment import Shipment
from app.services import carrier_tracking, notifications
from app.services.webhooks import emit_webhook
from app.tenant_context import get_current_tenant_id

router = APIRouter(tags=["integrations"])


class TrackBody(BaseModel):
    carrier: str
    tracking_number: str = Field(alias="trackingNumber")
    shipment_id: str | None = Field(default=None, alias="shipmentId")
    apply_to_shipment: bool = Field(default=True, alias="applyToShipment")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class NotifyBody(BaseModel):
    channel: str  # sms | whatsapp
    template_code: str = Field(alias="templateCode")
    to_address: str = Field(alias="toAddress")
    payload: dict | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.post("/integrations/carriers/track", dependencies=[Depends(require_module("shipments"))])
def track_carrier(body: TrackBody, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        result = carrier_tracking.track_shipment(body.carrier, body.tracking_number)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e

    shipment_out = None
    if body.shipment_id and body.apply_to_shipment:
        s = db.get(Shipment, body.shipment_id)
        if not s:
            raise HTTPException(status_code=404, detail="Shipment not found")
        mapped = result.get("mappedStatusCode")
        location = None
        # Prefer a human-readable status for location label when available
        detail = result.get("statusDetail") or result.get("message")
        if detail:
            location = str(detail)[:200]
        prev = s.status_code
        if mapped and db.get(LkShipmentTrackingStatus, mapped):
            s.status_code = mapped
            s.last_status_at = datetime.now(timezone.utc)
        if location:
            s.location_label = location
        s.tracking_number = body.tracking_number
        s.carrier_code = str(result.get("carrier") or body.carrier or "").lower() or s.carrier_code
        s.external_provider = str(result.get("provider") or result.get("carrier") or body.carrier or "").lower() or s.external_provider
        db.commit()
        db.refresh(s)
        shipment_crud.invalidate_shipment_list_caches()
        tid = get_current_tenant_id() or s.tenant_id
        if mapped and mapped != prev:
            emit_webhook(
                db,
                tid,
                "shipment.status_changed",
                {
                    "id": s.id,
                    "trackingPublicId": s.tracking_public_id,
                    "statusCode": s.status_code,
                    "previousStatusCode": prev,
                    "carrier": result.get("carrier"),
                    "trackingNumber": body.tracking_number,
                },
            )
            db.commit()
        shipment_out = shipment_crud.shipment_admin_row(db, s)
        result["shipment"] = shipment_out
    return result


@router.post("/integrations/notifications", dependencies=[Depends(require_module("invoices"))])
def enqueue_notify(body: NotifyBody, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        row = notifications.enqueue_notification(
            db,
            channel=body.channel,
            template_code=body.template_code,
            to_address=body.to_address,
            payload=body.payload,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return {
        "id": row.id,
        "status": row.status,
        "channel": row.channel,
        "templateCode": row.template_code,
        "lastError": row.last_error,
    }
