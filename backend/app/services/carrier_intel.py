"""Carrier intel application service — subscribe, rates, position, apply updates."""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.crud.shipment import invalidate_shipment_list_caches, shipment_admin_row
from app.models.carrier_intel import (
    CarrierTrackingSubscription,
    ExternalBooking,
    ProviderUsageLog,
    RateQuoteCache,
)
from app.models.lookups import LkShipmentTrackingStatus
from app.models.shipment import Shipment
from app.services.providers import (
    get_position_provider,
    get_rate_provider,
    provider_status_summary,
)
from app.services.providers.vizion import VizionProvider, extract_vizion_update
from app.services.webhooks import emit_webhook
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _owned_shipment(db: Session, shipment_id: str) -> Shipment | None:
    s = db.get(Shipment, shipment_id)
    if not s or s.tenant_id != _tid():
        return None
    return s


def log_usage(
    db: Session,
    *,
    provider: str,
    operation: str,
    units: int = 1,
    shipment_id: str | None = None,
    enquiry_id: str | None = None,
    meta: dict[str, Any] | None = None,
) -> None:
    db.add(
        ProviderUsageLog(
            id=new_id(),
            tenant_id=_tid(),
            provider=provider,
            operation=operation,
            units=units,
            shipment_id=shipment_id,
            enquiry_id=enquiry_id,
            meta_json=meta,
        )
    )


def tenant_usage_today(db: Session, provider: str) -> int:
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    q = select(func.coalesce(func.sum(ProviderUsageLog.units), 0)).where(
        ProviderUsageLog.tenant_id == _tid(),
        ProviderUsageLog.provider == provider,
        ProviderUsageLog.created_at >= start,
    )
    return int(db.scalar(q) or 0)


def apply_status_update(
    db: Session,
    s: Shipment,
    *,
    mapped_status: str | None,
    location_label: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    extra: dict[str, Any] | None = None,
    emit_event: bool = True,
    event_source: str | None = None,
) -> dict[str, Any]:
    """Idempotent-ish status/location apply + optional outbound webhook."""
    prev = s.status_code
    now = datetime.now(timezone.utc)
    if mapped_status and db.get(LkShipmentTrackingStatus, mapped_status):
        if mapped_status != s.status_code:
            s.status_code = mapped_status
            s.last_status_at = now
    if location_label:
        s.location_label = str(location_label)[:500]
    if latitude is not None:
        s.latitude = latitude
        s.last_lat = latitude
    if longitude is not None:
        s.longitude = longitude
        s.last_lon = longitude
    if latitude is not None or longitude is not None:
        s.last_position_at = now
    if extra:
        for key, val in extra.items():
            if val is not None and hasattr(s, key):
                setattr(s, key, val)
    db.flush()
    invalidate_shipment_list_caches()
    tid = s.tenant_id
    if emit_event and mapped_status and mapped_status != prev:
        emit_webhook(
            db,
            tid,
            "shipment.status_changed",
            {
                "id": s.id,
                "trackingPublicId": s.tracking_public_id,
                "statusCode": s.status_code,
                "previousStatusCode": prev,
                "source": event_source,
            },
        )
    elif emit_event and (latitude is not None or longitude is not None):
        emit_webhook(
            db,
            tid,
            "shipment.position_updated",
            {
                "id": s.id,
                "trackingPublicId": s.tracking_public_id,
                "latitude": float(s.last_lat) if s.last_lat is not None else None,
                "longitude": float(s.last_lon) if s.last_lon is not None else None,
                "source": event_source,
            },
        )
    return shipment_admin_row(db, s)


def subscribe_vizion(
    db: Session,
    *,
    shipment_id: str,
    container_id: str | None = None,
    bill_of_lading: str | None = None,
    carrier_scac: str | None = None,
) -> dict[str, Any]:
    s = _owned_shipment(db, shipment_id)
    if not s:
        raise LookupError("Shipment not found")

    settings = get_settings()
    public_base = (settings.root_url or "").rstrip("/")
    if not public_base:
        raise ValueError("ROOT_URL must be set for Vizion callback URLs")
    callback_url = f"{public_base}/api/integrations/webhooks/vizion"

    container = (container_id or s.container_id or "").strip().upper() or None
    bol = (bill_of_lading or s.bill_of_lading or "").strip() or None
    if not container and not bol:
        raise ValueError("container_id or bill_of_lading required")

    provider = VizionProvider()
    result = provider.subscribe(
        container_id=container,
        bill_of_lading=bol,
        carrier_scac=carrier_scac or s.carrier_code,
        callback_url=callback_url,
    )
    log_usage(db, provider="vizion", operation="subscribe", shipment_id=s.id, meta={"status": result.get("status")})

    if result.get("status") != "ok" or not result.get("referenceId"):
        return {"subscription": None, "providerResult": result, "shipment": shipment_admin_row(db, s)}

    ref = str(result["referenceId"])
    s.container_id = container or s.container_id
    s.bill_of_lading = bol or s.bill_of_lading
    s.vizion_reference_id = ref
    s.external_provider = "vizion"
    if carrier_scac:
        s.carrier_code = carrier_scac.strip().upper()

    existing = db.scalars(
        select(CarrierTrackingSubscription).where(
            CarrierTrackingSubscription.tenant_id == s.tenant_id,
            CarrierTrackingSubscription.provider == "vizion",
            CarrierTrackingSubscription.external_ref == ref,
        )
    ).first()
    if existing:
        existing.shipment_id = s.id
        existing.container_id = container
        existing.bill_of_lading = bol
        existing.status = "active"
        sub = existing
    else:
        sub = CarrierTrackingSubscription(
            id=new_id(),
            tenant_id=s.tenant_id,
            shipment_id=s.id,
            provider="vizion",
            external_ref=ref,
            container_id=container,
            bill_of_lading=bol,
            status="active",
        )
        db.add(sub)
    db.commit()
    db.refresh(s)
    invalidate_shipment_list_caches()
    return {
        "subscription": {
            "id": sub.id,
            "provider": sub.provider,
            "externalRef": sub.external_ref,
            "status": sub.status,
        },
        "providerResult": result,
        "shipment": shipment_admin_row(db, s),
    }


def apply_vizion_webhook(db: Session, event: dict[str, Any]) -> dict[str, Any]:
    from app.tenant_context import apply_rls_session, set_tenant_context

    parsed = extract_vizion_update(event)
    ref = parsed.get("referenceId")
    if not ref:
        raise ValueError("reference id missing from Vizion payload")

    # Resolve tenant via opaque subscription id (not payload tenant). Bypass RLS for lookup.
    set_tenant_context(platform=True)
    apply_rls_session(db, platform=True)

    sub = db.scalars(
        select(CarrierTrackingSubscription).where(
            CarrierTrackingSubscription.provider == "vizion",
            CarrierTrackingSubscription.external_ref == str(ref),
        )
    ).first()
    if not sub:
        s = db.scalars(select(Shipment).where(Shipment.vizion_reference_id == str(ref))).first()
        if not s:
            raise LookupError("Unknown Vizion subscription")
        tenant_id = s.tenant_id
    else:
        s = db.get(Shipment, sub.shipment_id)
        if not s:
            raise LookupError("Shipment not found for subscription")
        tenant_id = sub.tenant_id
        sub.last_event_at = datetime.now(timezone.utc)
        sub.last_payload = event

    set_tenant_context(tenant_id=tenant_id)
    apply_rls_session(db, tenant_id)

    extra: dict[str, Any] = {"external_provider": "vizion", "vizion_reference_id": str(ref)}
    if parsed.get("containerId"):
        extra["container_id"] = parsed["containerId"]
    if parsed.get("vesselImo"):
        extra["vessel_imo"] = parsed["vesselImo"]
    if parsed.get("vesselName"):
        extra["vessel_name"] = parsed["vesselName"]

    row = apply_status_update(
        db,
        s,
        mapped_status=parsed.get("mappedStatusCode"),
        location_label=parsed.get("locationLabel") or parsed.get("statusDetail"),
        latitude=parsed.get("latitude"),
        longitude=parsed.get("longitude"),
        extra=extra,
        event_source="vizion",
    )
    db.commit()
    return {"ok": True, "shipmentId": s.id, "statusCode": s.status_code, "shipment": row}


def _request_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def search_rates(
    db: Session,
    *,
    provider: str,
    request: dict[str, Any],
    enquiry_id: str | None = None,
    quotation_id: str | None = None,
    bypass_cache: bool = False,
) -> dict[str, Any]:
    settings = get_settings()
    ttl_min = max(1, int(getattr(settings, "rate_quote_cache_ttl_minutes", 30) or 30))
    prov = get_rate_provider(provider)
    req = dict(request)
    req["_provider"] = provider
    rh = _request_hash(req)
    now = datetime.now(timezone.utc)

    if not bypass_cache:
        cached = db.scalars(
            select(RateQuoteCache).where(
                RateQuoteCache.tenant_id == _tid(),
                RateQuoteCache.provider == provider,
                RateQuoteCache.request_hash == rh,
                RateQuoteCache.expires_at > now,
            )
        ).first()
        if cached and cached.response_json:
            out = dict(cached.response_json)
            out["cached"] = True
            out["cacheId"] = cached.id
            return out

    result = prov.get_rates(request)
    log_usage(
        db,
        provider=provider,
        operation="get_rates",
        enquiry_id=enquiry_id,
        meta={"status": result.get("status"), "quotes": len(result.get("quotes") or [])},
    )

    quotes = result.get("quotes") or []
    cache_row = RateQuoteCache(
        id=new_id(),
        tenant_id=_tid(),
        provider=provider,
        enquiry_id=enquiry_id,
        quotation_id=quotation_id,
        request_hash=rh,
        request_json=request,
        response_json=result,
        quotes_count=len(quotes),
        expires_at=now + timedelta(minutes=ttl_min),
    )
    db.add(cache_row)
    db.commit()
    result = dict(result)
    result["cached"] = False
    result["cacheId"] = cache_row.id
    return result


def refresh_position(
    db: Session,
    *,
    shipment_id: str,
    provider: str | None = None,
) -> dict[str, Any]:
    s = _owned_shipment(db, shipment_id)
    if not s:
        raise LookupError("Shipment not found")

    settings = get_settings()
    min_interval = max(1, int(getattr(settings, "position_cache_min_minutes", 15) or 15))
    if s.last_position_at:
        age = datetime.now(timezone.utc) - (
            s.last_position_at
            if s.last_position_at.tzinfo
            else s.last_position_at.replace(tzinfo=timezone.utc)
        )
        if age < timedelta(minutes=min_interval):
            return {
                "status": "cached",
                "message": f"Position refreshed less than {min_interval}m ago",
                "shipment": shipment_admin_row(db, s),
            }

    # Infer provider
    prov_code = (provider or "").strip().lower()
    if not prov_code:
        if s.vessel_imo or s.vessel_mmsi or (s.service_type_code or "").lower() in ("sea", "fcl", "lcl"):
            prov_code = "marinetraffic"
        elif s.flight_iata or s.flight_number or (s.service_type_code or "").lower() == "air":
            prov_code = "airlabs"
        else:
            raise ValueError("Cannot infer position provider; pass provider=marinetraffic|airlabs")

    daily_cap = int(getattr(settings, "provider_daily_position_cap", 200) or 200)
    used = tenant_usage_today(db, prov_code)
    if used >= daily_cap:
        raise ValueError(f"Daily position credit cap reached for {prov_code} ({daily_cap})")

    prov = get_position_provider(prov_code)
    if prov_code == "marinetraffic":
        result = prov.get_position(vessel_imo=s.vessel_imo, vessel_mmsi=s.vessel_mmsi)
    else:
        result = prov.get_position(flight_iata=s.flight_iata or s.flight_number)

    log_usage(db, provider=prov_code, operation="get_position", shipment_id=s.id, meta={"status": result.get("status")})

    if result.get("status") != "ok":
        db.commit()
        return {"providerResult": result, "shipment": shipment_admin_row(db, s)}

    extra: dict[str, Any] = {"external_provider": prov_code}
    if result.get("vesselName"):
        extra["vessel_name"] = result["vesselName"]
    if result.get("vesselImo"):
        extra["vessel_imo"] = result["vesselImo"]
    if result.get("vesselMmsi"):
        extra["vessel_mmsi"] = result["vesselMmsi"]
    if result.get("flightIata"):
        extra["flight_iata"] = result["flightIata"]
    if result.get("depIata"):
        extra["dep_iata"] = result["depIata"]
    if result.get("arrIata"):
        extra["arr_iata"] = result["arrIata"]

    mapped = result.get("mappedStatusCode")
    row = apply_status_update(
        db,
        s,
        mapped_status=mapped,
        location_label=result.get("statusDetail"),
        latitude=result.get("latitude"),
        longitude=result.get("longitude"),
        extra=extra,
        event_source=prov_code,
    )
    db.commit()
    return {"providerResult": result, "shipment": row}


def cargoai_schedules(db: Session, request: dict[str, Any], enquiry_id: str | None = None) -> dict[str, Any]:
    from app.services.providers.cargoai import CargoAiProvider

    result = CargoAiProvider().get_schedules(request)
    log_usage(db, provider="cargoai", operation="schedules", enquiry_id=enquiry_id, meta={"status": result.get("status")})
    db.commit()
    return result


def cargoai_book(
    db: Session,
    *,
    quote_id: str,
    user_id: str,
    enquiry_id: str | None = None,
    quotation_id: str | None = None,
    shipment_id: str | None = None,
    reference: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    from app.services.providers.cargoai import CargoAiProvider

    result = CargoAiProvider().book(
        {"quoteId": quote_id, "confirm": True, "reference": reference, "notes": notes}
    )
    log_usage(
        db,
        provider="cargoai",
        operation="book",
        enquiry_id=enquiry_id,
        shipment_id=shipment_id,
        meta={"status": result.get("status")},
    )
    row = ExternalBooking(
        id=new_id(),
        tenant_id=_tid(),
        provider="cargoai",
        enquiry_id=enquiry_id,
        quotation_id=quotation_id,
        shipment_id=shipment_id,
        external_booking_id=result.get("bookingId"),
        awb_number=result.get("awbNumber"),
        status="ok" if result.get("status") == "ok" else "error",
        requested_by_user_id=user_id,
        request_json={"quoteId": quote_id, "reference": reference, "notes": notes},
        response_json=result,
    )
    db.add(row)
    if shipment_id and result.get("awbNumber"):
        s = _owned_shipment(db, shipment_id)
        if s:
            s.awb_number = result["awbNumber"]
            s.external_provider = "cargoai"
    db.commit()
    return {
        "booking": {
            "id": row.id,
            "externalBookingId": row.external_booking_id,
            "awbNumber": row.awb_number,
            "status": row.status,
        },
        "providerResult": result,
    }


def list_providers() -> list[dict[str, Any]]:
    return provider_status_summary()
