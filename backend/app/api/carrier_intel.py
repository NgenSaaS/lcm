"""Carrier intel API — rates, Vizion subscribe, positions, CargoAi, inbound webhooks."""
from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import StaffUser, require_module
from app.services import carrier_intel as ci
from app.services.providers.vizion import verify_vizion_signature

_log = logging.getLogger(__name__)

router = APIRouter(
    prefix="/integrations",
    tags=["carrier-intel"],
    dependencies=[Depends(require_module("carrier_intel"))],
)
webhook_router = APIRouter(prefix="/integrations", tags=["carrier-intel"])


class CamelModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class VizionSubscribeBody(CamelModel):
    shipment_id: str = Field(alias="shipmentId")
    container_id: str | None = Field(default=None, alias="containerId")
    bill_of_lading: str | None = Field(default=None, alias="billOfLading")
    carrier_scac: str | None = Field(default=None, alias="carrierScac")


class RatesSearchBody(CamelModel):
    provider: str = "searates"
    shipping_type: str | None = Field(default="FCL", alias="shippingType")
    points: list[dict] | None = None
    origin: str | None = None
    destination: str | None = None
    weight: float | None = None
    volume: float | None = None
    containers: list[dict] | None = None
    departure_date: str | None = Field(default=None, alias="departureDate")
    pieces: int | None = None
    enquiry_id: str | None = Field(default=None, alias="enquiryId")
    quotation_id: str | None = Field(default=None, alias="quotationId")
    bypass_cache: bool = Field(default=False, alias="bypassCache")


class PositionRefreshBody(CamelModel):
    shipment_id: str = Field(alias="shipmentId")
    provider: str | None = None


class CargoAiSchedulesBody(CamelModel):
    origin: str
    destination: str
    departure_date: str | None = Field(default=None, alias="departureDate")
    weight: float | None = None
    volume: float | None = None
    enquiry_id: str | None = Field(default=None, alias="enquiryId")


class CargoAiBookBody(CamelModel):
    quote_id: str = Field(alias="quoteId")
    confirm: bool = False
    enquiry_id: str | None = Field(default=None, alias="enquiryId")
    quotation_id: str | None = Field(default=None, alias="quotationId")
    shipment_id: str | None = Field(default=None, alias="shipmentId")
    reference: str | None = None
    notes: str | None = None


@router.get("/carrier-intel/providers")
def list_providers(_user: StaffUser):
    return {"providers": ci.list_providers()}


@router.post("/vizion/subscribe")
def vizion_subscribe(body: VizionSubscribeBody, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return ci.subscribe_vizion(
            db,
            shipment_id=body.shipment_id,
            container_id=body.container_id,
            bill_of_lading=body.bill_of_lading,
            carrier_scac=body.carrier_scac,
        )
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/rates/search")
def rates_search(body: RatesSearchBody, _user: StaffUser, db: Session = Depends(get_db)):
    provider = (body.provider or "searates").strip().lower()
    request: dict = {
        "shippingType": body.shipping_type or "FCL",
        "points": body.points,
        "weight": body.weight,
        "volume": body.volume,
        "containers": body.containers,
        "origin": body.origin,
        "destination": body.destination,
        "departureDate": body.departure_date,
        "pieces": body.pieces,
    }
    # SeaRates needs points; build from origin/destination when missing
    if provider == "searates" and not request.get("points"):
        if not body.origin or not body.destination:
            raise HTTPException(status_code=400, detail="points or origin+destination required")
        request["points"] = [
            {"code": body.origin, "type": "port"},
            {"code": body.destination, "type": "port"},
        ]
    if provider == "cargoai" and (not body.origin or not body.destination):
        raise HTTPException(status_code=400, detail="origin and destination required for CargoAi")
    try:
        return ci.search_rates(
            db,
            provider=provider,
            request=request,
            enquiry_id=body.enquiry_id,
            quotation_id=body.quotation_id,
            bypass_cache=body.bypass_cache,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/positions/refresh")
def positions_refresh(body: PositionRefreshBody, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return ci.refresh_position(db, shipment_id=body.shipment_id, provider=body.provider)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/cargoai/schedules")
def cargoai_schedules(body: CargoAiSchedulesBody, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return ci.cargoai_schedules(
            db,
            {
                "origin": body.origin,
                "destination": body.destination,
                "departureDate": body.departure_date,
                "weight": body.weight,
                "volume": body.volume,
            },
            enquiry_id=body.enquiry_id,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/cargoai/book")
def cargoai_book(body: CargoAiBookBody, user: StaffUser, db: Session = Depends(get_db)):
    if not body.confirm:
        raise HTTPException(
            status_code=400,
            detail="confirm=true required — bookings are never silent",
        )
    try:
        return ci.cargoai_book(
            db,
            quote_id=body.quote_id,
            user_id=user.id,
            enquiry_id=body.enquiry_id,
            quotation_id=body.quotation_id,
            shipment_id=body.shipment_id,
            reference=body.reference,
            notes=body.notes,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@webhook_router.post("/webhooks/vizion")
async def vizion_inbound_webhook(request: Request, db: Session = Depends(get_db)):
    """Inbound Vizion container milestones (CSRF-exempt)."""
    body = await request.body()
    settings = get_settings()
    secret = (settings.vizion_webhook_secret or "").strip()
    is_prod = (settings.environment or "").lower() == "production"
    if secret or is_prod:
        sig = (
            request.headers.get("X-Vizion-Signature")
            or request.headers.get("X-Signature")
            or request.headers.get("X-LCM-Signature")
        )
        if not secret:
            raise HTTPException(status_code=503, detail="VIZION_WEBHOOK_SECRET not configured")
        if not verify_vizion_signature(body, sig, secret):
            raise HTTPException(status_code=400, detail="Invalid signature")

    try:
        event = json.loads(body.decode("utf-8") or "{}")
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail="Invalid JSON") from e

    try:
        result = ci.apply_vizion_webhook(db, event)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e

    _log.info("vizion webhook ok shipment=%s", result.get("shipmentId"))
    return result
