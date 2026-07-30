"""Carrier tracking facade — delegates to provider registry (FedEx/DHL/…)."""
from __future__ import annotations

import re
from typing import Any

from app.services.providers import get_track_provider

# Map free-text / carrier status phrases → lk_shipment_tracking_status.code
_STATUS_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"deliver", re.I), "delivered"),
    (re.compile(r"delay|exception|hold|customs", re.I), "delayed"),
    (re.compile(r"transit|out for delivery|on the way", re.I), "in_transit"),
    (re.compile(r"loaded|depart|picked up|pickup", re.I), "loaded"),
    (re.compile(r"label|created|info received|to.?be.?pick", re.I), "to_be_picked_up"),
]


def map_carrier_status_to_code(raw_status: str | None) -> str | None:
    """Best-effort map of carrier status text to CRM shipment status codes."""
    if not raw_status:
        return None
    for pattern, code in _STATUS_RULES:
        if pattern.search(str(raw_status)):
            return code
    return None


def track_shipment(carrier: str, tracking_number: str, **kwargs: Any) -> dict[str, Any]:
    """Return normalized tracking status via provider registry."""
    tn = (tracking_number or "").strip()
    if not tn:
        raise ValueError("tracking_number is required")
    carrier_l = (carrier or "").strip().lower()
    if carrier_l in ("maersk",):
        return {
            "carrier": "maersk",
            "provider": "maersk",
            "trackingNumber": tn,
            "status": "pending_connector",
            "mappedStatusCode": None,
            "events": [],
            "message": "Maersk connector planned — use FedEx/DHL or Vizion for sea containers",
        }
    try:
        provider = get_track_provider(carrier_l)
    except ValueError as e:
        raise ValueError("carrier must be fedex, dhl, vizion, airlabs, cargoai, or maersk") from e

    result = provider.track(tn, **kwargs)
    if "carrier" not in result:
        result["carrier"] = getattr(provider, "code", carrier_l)
    mapped = result.get("mappedStatusCode")
    if not mapped:
        mapped = map_carrier_status_to_code(
            str(result.get("statusDetail") or result.get("status") or "")
        )
    result["mappedStatusCode"] = mapped
    return result
