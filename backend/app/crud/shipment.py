"""Shipment CRUD — admin list/update; portal uses scoped queries in routers."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.crud.list_query import invalidate_list_cache, list_shipments_page, tenant_list_keys
from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList
from app.models import Client, Invoice, LkShipmentTrackingStatus, Shipment
from app.schemas.shipment import ShipmentPatch
from app.services.webhooks import emit_webhook
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _owned_shipment(db: Session, shipment_id: str) -> Shipment | None:
    s = db.get(Shipment, shipment_id)
    if not s or s.tenant_id != _tid():
        return None
    return s


def _status_labels(db: Session) -> dict[str, str]:
    rows = db.scalars(select(LkShipmentTrackingStatus)).all()
    return {r.code: r.label for r in rows}


def _num(v: Decimal | float | None) -> float | None:
    if v is None:
        return None
    if isinstance(v, Decimal):
        return float(v)
    return float(v)


def _intel_fields(s: Shipment) -> dict[str, Any]:
    return {
        "carrierCode": s.carrier_code,
        "trackingNumber": s.tracking_number,
        "containerId": s.container_id,
        "billOfLading": s.bill_of_lading,
        "awbNumber": s.awb_number,
        "vesselImo": s.vessel_imo,
        "vesselMmsi": s.vessel_mmsi,
        "vesselName": s.vessel_name,
        "flightIata": s.flight_iata,
        "flightNumber": s.flight_number,
        "depIata": s.dep_iata,
        "arrIata": s.arr_iata,
        "lastLat": _num(s.last_lat),
        "lastLon": _num(s.last_lon),
        "lastPositionAt": s.last_position_at,
        "vizionReferenceId": s.vizion_reference_id,
        "externalProvider": s.external_provider,
    }


def shipment_to_public_dict(
    s: Shipment,
    *,
    status_labels: dict[str, str] | None = None,
    db: Session | None = None,
) -> dict[str, Any]:
    labels = status_labels if status_labels is not None else (_status_labels(db) if db is not None else {})
    base = {
        "id": s.id,
        "trackingPublicId": s.tracking_public_id,
        "clientId": s.client_id,
        "invoiceId": s.invoice_id,
        "statusCode": s.status_code,
        "statusLabel": labels.get(s.status_code, s.status_code),
        "serviceType": s.service_type_code,
        "locationLabel": s.location_label,
        "latitude": _num(s.latitude),
        "longitude": _num(s.longitude),
        "lastStatusAt": s.last_status_at,
        "updatedAt": s.updated_at,
    }
    base.update(_intel_fields(s))
    return base


def _admin_row_from_mapping(row: Any, status_labels: dict[str, str]) -> dict[str, Any]:
    code = row["status_code"]
    return {
        "id": row["id"],
        "trackingPublicId": row["tracking_public_id"],
        "clientId": row["client_id"],
        "invoiceId": row["invoice_id"],
        "statusCode": code,
        "statusLabel": status_labels.get(code, code),
        "serviceType": row.get("service_type_code"),
        "locationLabel": row["location_label"],
        "latitude": _num(row["latitude"]),
        "longitude": _num(row["longitude"]),
        "lastStatusAt": row["last_status_at"],
        "updatedAt": row["updated_at"],
        "clientName": row["client_name"],
        "invoiceNumber": row["invoice_number"],
        "carrierCode": row.get("carrier_code"),
        "trackingNumber": row.get("tracking_number"),
        "containerId": row.get("container_id"),
        "billOfLading": row.get("bill_of_lading"),
        "awbNumber": row.get("awb_number"),
        "vesselImo": row.get("vessel_imo"),
        "vesselMmsi": row.get("vessel_mmsi"),
        "vesselName": row.get("vessel_name"),
        "flightIata": row.get("flight_iata"),
        "flightNumber": row.get("flight_number"),
        "depIata": row.get("dep_iata"),
        "arrIata": row.get("arr_iata"),
        "lastLat": _num(row.get("last_lat")),
        "lastLon": _num(row.get("last_lon")),
        "lastPositionAt": row.get("last_position_at"),
        "vizionReferenceId": row.get("vizion_reference_id"),
        "externalProvider": row.get("external_provider"),
    }


def count_shipments(db: Session) -> int:
    q = with_tenant_filter(select(func.count()).select_from(Shipment), Shipment, _tid())
    return int(db.scalar(q) or 0)


def list_shipments_admin_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
    cursor: str | None = None,
) -> PaginatedList:
    """Bounded page with JOINs, cached count, optional keyset cursor."""
    status_labels = _status_labels(db)
    return list_shipments_page(
        db,
        count_fn=count_shipments,
        row_builder=_admin_row_from_mapping,
        status_labels=status_labels,
        limit=limit,
        offset=offset,
        cursor=cursor,
    )


def invalidate_shipment_list_caches() -> None:
    invalidate_list_cache(*tenant_list_keys("shipments"))


def list_shipments_admin(db: Session) -> list[dict[str, Any]]:
    """First page only (legacy). Prefer ``list_shipments_admin_page`` at scale."""
    return list_shipments_admin_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def shipment_admin_row(db: Session, s: Shipment) -> dict[str, Any]:
    base = shipment_to_public_dict(s, db=db)
    cli = db.get(Client, s.client_id)
    inv = db.get(Invoice, s.invoice_id)
    base["clientName"] = (cli.company_name or cli.client_name) if cli else None
    base["invoiceNumber"] = inv.invoice_id if inv else None
    return base


_INTEL_PATCH_KEYS = (
    "carrier_code",
    "tracking_number",
    "container_id",
    "bill_of_lading",
    "awb_number",
    "vessel_imo",
    "vessel_mmsi",
    "vessel_name",
    "flight_iata",
    "flight_number",
    "dep_iata",
    "arr_iata",
)


def patch_shipment(db: Session, shipment_id: str, body: ShipmentPatch) -> dict[str, Any] | None:
    s = _owned_shipment(db, shipment_id)
    if not s:
        return None
    data = body.model_dump(exclude_unset=True)
    prev_status = s.status_code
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
        if data["latitude"] is not None:
            s.last_lat = data["latitude"]
            s.last_position_at = datetime.now(timezone.utc)
    if "longitude" in data:
        s.longitude = data["longitude"]
        if data["longitude"] is not None:
            s.last_lon = data["longitude"]
            s.last_position_at = datetime.now(timezone.utc)
    for key in _INTEL_PATCH_KEYS:
        if key in data:
            val = data[key]
            if isinstance(val, str) and key in ("container_id", "carrier_code", "flight_iata"):
                val = val.strip().upper() or None
            elif isinstance(val, str):
                val = val.strip() or None
            setattr(s, key, val)
    db.commit()
    db.refresh(s)
    invalidate_shipment_list_caches()
    if "status_code" in data and s.status_code != prev_status:
        emit_webhook(
            db,
            s.tenant_id,
            "shipment.status_changed",
            {
                "id": s.id,
                "trackingPublicId": s.tracking_public_id,
                "statusCode": s.status_code,
                "previousStatusCode": prev_status,
                "source": "staff_patch",
            },
        )
        db.commit()
    return shipment_admin_row(db, s)
