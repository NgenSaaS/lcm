"""Vizion ocean container milestones — subscribe + webhook apply helpers."""
from __future__ import annotations

import hashlib
import hmac
import logging
import re
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import not_configured

_log = logging.getLogger(__name__)

VIZION_API_BASE = "https://prod.vizionapi.com"

# Map Vizion milestone / payload phrases → lk_shipment_tracking_status.code
_VIZION_STATUS_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"deliver|gate.?out.?empty|empty.?return", re.I), "delivered"),
    (re.compile(r"delay|exception|hold|customs|demurrage", re.I), "delayed"),
    (re.compile(r"vessel.?depart|in.?transit|on.?board|loaded.?on.?vessel|depart", re.I), "in_transit"),
    (re.compile(r"gate.?in|arrived|discharge|unload|berth", re.I), "in_transit"),
    (re.compile(r"load|picked.?up|pickup|gate.?out.?full", re.I), "loaded"),
    (re.compile(r"book|created|info.?receiv|to.?be.?pick", re.I), "to_be_picked_up"),
]


def map_vizion_status_to_code(raw: str | None) -> str | None:
    if not raw:
        return None
    for pattern, code in _VIZION_STATUS_RULES:
        if pattern.search(str(raw)):
            return code
    return None


class VizionProvider:
    code = "vizion"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.vizion_enabled and (s.vizion_api_key or "").strip())

    def subscribe(
        self,
        *,
        container_id: str | None = None,
        bill_of_lading: str | None = None,
        carrier_scac: str | None = None,
        callback_url: str,
        **_kwargs: Any,
    ) -> dict[str, Any]:
        s = get_settings()
        if not s.vizion_enabled:
            return not_configured(self.code, message="VIZION_ENABLED=false")
        key = (s.vizion_api_key or "").strip()
        if not key:
            return not_configured(self.code, message="Set VIZION_API_KEY")

        payload: dict[str, Any] = {"callback_url": callback_url}
        if container_id:
            payload["container_id"] = container_id.strip().upper()
        if bill_of_lading:
            payload["bill_of_lading"] = bill_of_lading.strip()
        if carrier_scac:
            payload["carrier_scac"] = carrier_scac.strip().upper()

        if not (payload.get("container_id") or payload.get("bill_of_lading")):
            raise ValueError("container_id or bill_of_lading is required")

        try:
            with httpx.Client(timeout=30.0) as client:
                r = client.post(
                    f"{VIZION_API_BASE}/references",
                    headers={
                        "X-API-Key": key,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    json=payload,
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "status": "error",
                        "message": str(data.get("message") or data.get("error") or r.text)[:300],
                        "raw": data,
                    }
                ref_id = (
                    data.get("id")
                    or data.get("reference_id")
                    or (data.get("reference") or {}).get("id")
                )
                return {
                    "provider": self.code,
                    "status": "ok",
                    "referenceId": str(ref_id) if ref_id else None,
                    "raw": data,
                }
        except Exception as e:
            _log.warning("Vizion subscribe failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "message": str(e),
            }

    def track(self, tracking_number: str, **kwargs: Any) -> dict[str, Any]:
        """Fetch reference by id when available; otherwise not supported as poll track."""
        s = get_settings()
        if not self.is_configured():
            return not_configured(self.code, message="Set VIZION_API_KEY")
        ref = (kwargs.get("reference_id") or tracking_number or "").strip()
        if not ref:
            raise ValueError("reference_id required for Vizion track")
        key = (s.vizion_api_key or "").strip()
        try:
            with httpx.Client(timeout=25.0) as client:
                r = client.get(
                    f"{VIZION_API_BASE}/references/{ref}",
                    headers={"X-API-Key": key, "Accept": "application/json"},
                )
                data = r.json() if r.content else {}
                payload = data.get("payload") or data
                milestones = payload.get("milestones") or data.get("milestones") or []
                latest = ""
                if milestones:
                    m0 = milestones[-1] if isinstance(milestones[-1], dict) else {}
                    latest = str(
                        m0.get("description")
                        or m0.get("event")
                        or m0.get("milestone")
                        or m0.get("location")
                        or ""
                    )
                return {
                    "provider": self.code,
                    "carrier": self.code,
                    "trackingNumber": ref,
                    "status": "ok" if r.status_code < 400 else "error",
                    "statusDetail": latest,
                    "mappedStatusCode": map_vizion_status_to_code(latest),
                    "events": milestones if isinstance(milestones, list) else [],
                    "raw": data,
                }
        except Exception as e:
            _log.warning("Vizion track failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "message": str(e),
                "events": [],
            }


def verify_vizion_signature(body: bytes, signature: str | None, secret: str) -> bool:
    """HMAC-SHA256 of raw body vs Vizion/X-Vizion-Signature style header."""
    if not secret or not signature:
        return False
    digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    # Accept hex or sha256=hex
    sig = signature.strip()
    if sig.lower().startswith("sha256="):
        sig = sig.split("=", 1)[1].strip()
    return hmac.compare_digest(digest, sig)


def extract_vizion_update(event: dict[str, Any]) -> dict[str, Any]:
    """Normalize inbound webhook JSON into shipment-apply fields."""
    payload = event.get("payload") or event.get("reference") or event
    if not isinstance(payload, dict):
        payload = event

    ref_obj = event.get("reference")
    ref_from_obj = ref_obj.get("id") if isinstance(ref_obj, dict) else None
    ref_id = (
        event.get("id")
        or event.get("reference_id")
        or payload.get("id")
        or ref_from_obj
    )
    container = (
        payload.get("container_id")
        or payload.get("containerId")
        or event.get("container_id")
    )
    milestones = payload.get("milestones") or event.get("milestones") or []
    latest_raw = ""
    location = None
    vessel_imo = None
    vessel_name = None
    lat = lon = None

    if isinstance(milestones, list) and milestones:
        m = milestones[-1] if isinstance(milestones[-1], dict) else {}
        latest_raw = str(
            m.get("description") or m.get("event") or m.get("milestone") or m.get("location") or ""
        )
        location = m.get("location") or m.get("facility") or m.get("city")
        vessel_imo = m.get("vessel_imo") or m.get("imo") or payload.get("vessel_imo")
        vessel_name = m.get("vessel_name") or m.get("vessel") or payload.get("vessel_name")
        lat = m.get("latitude") or m.get("lat")
        lon = m.get("longitude") or m.get("lon") or m.get("lng")

    if not latest_raw:
        latest_raw = str(
            payload.get("current_status")
            or payload.get("status")
            or event.get("event")
            or event.get("type")
            or ""
        )

    return {
        "referenceId": str(ref_id) if ref_id else None,
        "containerId": str(container).upper() if container else None,
        "statusDetail": latest_raw,
        "mappedStatusCode": map_vizion_status_to_code(latest_raw),
        "locationLabel": str(location)[:200] if location else None,
        "vesselImo": str(vessel_imo) if vessel_imo else None,
        "vesselName": str(vessel_name) if vessel_name else None,
        "latitude": float(lat) if lat is not None else None,
        "longitude": float(lon) if lon is not None else None,
        "events": milestones if isinstance(milestones, list) else [],
        "raw": event,
    }
