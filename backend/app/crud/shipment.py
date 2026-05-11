"""Shipment CRUD — admin list/update; portal uses scoped queries in routers."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Client, Invoice, LkShipmentTrackingStatus, Shipment
from app.schemas.shipment import ShipmentPatch


def _status_labels(db: Session) -> dict[str, str]:
    rows = db.scalars(select(LkShipmentTrackingStatus)).all()
    return {r.code: r.label for r in rows}


def _num(v: Decimal | float | None) -> float | None:
    if v is None:
        return None
    if isinstance(v, Decimal):
        return float(v)
    return float(v)


def shipment_to_public_dict(db: Session, s: Shipment) -> dict[str, Any]:
    labels = _status_labels(db)
    return {
        "id": s.id,
        "trackingPublicId": s.tracking_public_id,
        "clientId": s.client_id,
        "invoiceId": s.invoice_id,
        "statusCode": s.status_code,
        "statusLabel": labels.get(s.status_code, s.status_code),
        "locationLabel": s.location_label,
        "latitude": _num(s.latitude),
        "longitude": _num(s.longitude),
        "lastStatusAt": s.last_status_at,
        "updatedAt": s.updated_at,
    }


def shipment_admin_row(db: Session, s: Shipment) -> dict[str, Any]:
    base = shipment_to_public_dict(db, s)
    cli = db.get(Client, s.client_id)
    inv = db.get(Invoice, s.invoice_id)
    base["clientName"] = (cli.company_name or cli.client_name) if cli else None
    base["invoiceNumber"] = inv.invoice_id if inv else None
    return base


def list_shipments_admin(db: Session) -> list[dict[str, Any]]:
    rows = db.scalars(select(Shipment).order_by(Shipment.updated_at.desc())).all()
    return [shipment_admin_row(db, s) for s in rows]


def patch_shipment(db: Session, shipment_id: str, body: ShipmentPatch) -> dict[str, Any] | None:
    s = db.get(Shipment, shipment_id)
    if not s:
        return None
    data = body.model_dump(exclude_unset=True)
    if "status_code" in data and data["status_code"] is not None:
        code = str(data["status_code"]).strip()
        exists = db.get(LkShipmentTrackingStatus, code)
        if not exists:
            raise ValueError(f"unknown status code: {code}")
        s.status_code = code
        s.last_status_at = datetime.now(timezone.utc)
    if "location_label" in data:
        s.location_label = data["location_label"]
    if "latitude" in data:
        s.latitude = data["latitude"]
    if "longitude" in data:
        s.longitude = data["longitude"]
    db.commit()
    db.refresh(s)
    return shipment_admin_row(db, s)
