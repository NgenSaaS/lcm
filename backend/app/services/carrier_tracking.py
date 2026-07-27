"""Carrier tracking connectors (FedEx / DHL) — MVP stubs with real HTTP when keys set."""
from __future__ import annotations

import logging
import re
from typing import Any

import httpx

from app.config import get_settings

_log = logging.getLogger(__name__)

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


def track_shipment(carrier: str, tracking_number: str) -> dict[str, Any]:
    """Return normalized tracking status. Uses live APIs when configured; else stub."""
    carrier_l = (carrier or "").strip().lower()
    tn = (tracking_number or "").strip()
    if not tn:
        raise ValueError("tracking_number is required")
    if carrier_l in ("fedex", "fx"):
        result = _track_fedex(tn)
    elif carrier_l in ("dhl",):
        result = _track_dhl(tn)
    elif carrier_l in ("maersk",):
        result = {
            "carrier": "maersk",
            "trackingNumber": tn,
            "status": "pending_connector",
            "mappedStatusCode": None,
            "events": [],
            "message": "Maersk connector planned — use FedEx/DHL for MVP",
        }
    else:
        raise ValueError("carrier must be fedex, dhl, or maersk")
    mapped = map_carrier_status_to_code(
        str(result.get("statusDetail") or result.get("status") or "")
    )
    if mapped:
        result["mappedStatusCode"] = mapped
    elif "mappedStatusCode" not in result:
        result["mappedStatusCode"] = None
    return result


def _track_fedex(tracking_number: str) -> dict[str, Any]:
    s = get_settings()
    cid = (s.fedex_client_id or "").strip()
    secret = (s.fedex_client_secret or "").strip()
    if not (cid and secret):
        return {
            "carrier": "fedex",
            "trackingNumber": tracking_number,
            "status": "not_configured",
            "events": [],
            "message": "Set FEDEX_CLIENT_ID / FEDEX_CLIENT_SECRET for live tracking",
        }
    # OAuth + track — simplified; production should cache tokens
    try:
        with httpx.Client(timeout=25.0) as client:
            tok = client.post(
                "https://apis.fedex.com/oauth/token",
                data={
                    "grant_type": "client_credentials",
                    "client_id": cid,
                    "client_secret": secret,
                },
            )
            if tok.status_code >= 400:
                return {
                    "carrier": "fedex",
                    "trackingNumber": tracking_number,
                    "status": "error",
                    "events": [],
                    "message": tok.text[:200],
                }
            access = tok.json().get("access_token")
            tr = client.post(
                "https://apis.fedex.com/track/v1/trackingnumbers",
                headers={"Authorization": f"Bearer {access}"},
                json={
                    "includeDetailedScans": True,
                    "trackingInfo": [
                        {"trackingNumberInfo": {"trackingNumber": tracking_number}}
                    ],
                },
            )
            data = tr.json() if tr.status_code < 500 else {}
            detail = _fedex_status_detail(data)
            return {
                "carrier": "fedex",
                "trackingNumber": tracking_number,
                "status": "ok" if tr.status_code < 400 else "error",
                "statusDetail": detail,
                "raw": data,
                "events": [],
            }
    except Exception as e:
        _log.warning("FedEx track failed: %s", e)
        return {
            "carrier": "fedex",
            "trackingNumber": tracking_number,
            "status": "error",
            "events": [],
            "message": str(e),
        }


def _track_dhl(tracking_number: str) -> dict[str, Any]:
    s = get_settings()
    key = (s.dhl_api_key or "").strip()
    if not key:
        return {
            "carrier": "dhl",
            "trackingNumber": tracking_number,
            "status": "not_configured",
            "events": [],
            "message": "Set DHL_API_KEY for live tracking",
        }
    try:
        with httpx.Client(timeout=25.0) as client:
            r = client.get(
                "https://api-eu.dhl.com/track/shipments",
                params={"trackingNumber": tracking_number},
                headers={"DHL-API-Key": key},
            )
            data = r.json() if r.content else {}
            detail = _dhl_status_detail(data)
            return {
                "carrier": "dhl",
                "trackingNumber": tracking_number,
                "status": "ok" if r.status_code < 400 else "error",
                "statusDetail": detail,
                "raw": data,
                "events": [],
            }
    except Exception as e:
        _log.warning("DHL track failed: %s", e)
        return {
            "carrier": "dhl",
            "trackingNumber": tracking_number,
            "status": "error",
            "events": [],
            "message": str(e),
        }


def _fedex_status_detail(data: dict[str, Any]) -> str:
    try:
        results = (
            data.get("output", {}).get("completeTrackResults")
            or data.get("completeTrackResults")
            or []
        )
        if not results:
            return ""
        track_results = results[0].get("trackResults") or []
        if not track_results:
            return ""
        latest = track_results[0].get("latestStatusDetail") or {}
        return str(latest.get("description") or latest.get("code") or "")
    except Exception:
        return ""


def _dhl_status_detail(data: dict[str, Any]) -> str:
    try:
        shipments = data.get("shipments") or []
        if not shipments:
            return ""
        status = shipments[0].get("status") or {}
        return str(status.get("description") or status.get("statusCode") or "")
    except Exception:
        return ""
