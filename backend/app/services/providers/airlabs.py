"""AirLabs flight status / position by IATA flight number."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import not_configured

_log = logging.getLogger(__name__)

_STATUS_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"landed|arrived", re.I), "delivered"),
    (re.compile(r"cancel|divert|delay", re.I), "delayed"),
    (re.compile(r"active|en.?route|in.?air|depart", re.I), "in_transit"),
    (re.compile(r"scheduled|gate", re.I), "to_be_picked_up"),
]


def map_airlabs_status_to_code(raw: str | None) -> str | None:
    if not raw:
        return None
    for pattern, code in _STATUS_RULES:
        if pattern.search(str(raw)):
            return code
    return None


class AirLabsProvider:
    code = "airlabs"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.airlabs_enabled and (s.airlabs_api_key or "").strip())

    def get_position(
        self,
        *,
        flight_iata: str | None = None,
        flight_number: str | None = None,
        **_kwargs: Any,
    ) -> dict[str, Any]:
        s = get_settings()
        if not s.airlabs_enabled:
            return not_configured(self.code, message="AIRLABS_ENABLED=false")
        key = (s.airlabs_api_key or "").strip()
        if not key:
            return not_configured(self.code, message="Set AIRLABS_API_KEY")

        flight = (flight_iata or flight_number or "").strip().upper().replace(" ", "")
        if not flight:
            raise ValueError("flight_iata is required")

        try:
            with httpx.Client(timeout=25.0) as client:
                r = client.get(
                    "https://airlabs.co/api/v9/flight",
                    params={"flight_iata": flight, "api_key": key},
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400 or data.get("error"):
                    err = data.get("error") or data.get("message") or r.text
                    return {
                        "provider": self.code,
                        "status": "error",
                        "message": str(err)[:300],
                        "raw": data,
                    }
                resp = data.get("response") if isinstance(data.get("response"), dict) else data
                status_text = str(
                    resp.get("status") or resp.get("flight_status") or resp.get("status_text") or ""
                )
                lat = _float(resp.get("lat") or resp.get("latitude"))
                lon = _float(resp.get("lng") or resp.get("lon") or resp.get("longitude"))
                return {
                    "provider": self.code,
                    "status": "ok",
                    "statusDetail": status_text,
                    "mappedStatusCode": map_airlabs_status_to_code(status_text),
                    "latitude": lat,
                    "longitude": lon,
                    "depIata": resp.get("dep_iata") or resp.get("dep_airport"),
                    "arrIata": resp.get("arr_iata") or resp.get("arr_airport"),
                    "flightIata": resp.get("flight_iata") or flight,
                    "positionAt": datetime.now(timezone.utc).isoformat(),
                    "raw": data,
                }
        except Exception as e:
            _log.warning("AirLabs flight failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "message": str(e),
            }

    def track(self, tracking_number: str, **kwargs: Any) -> dict[str, Any]:
        """Treat tracking_number as flight IATA for visibility track."""
        result = self.get_position(flight_iata=tracking_number, **kwargs)
        return {
            "provider": self.code,
            "carrier": self.code,
            "trackingNumber": tracking_number,
            "status": result.get("status"),
            "statusDetail": result.get("statusDetail"),
            "mappedStatusCode": result.get("mappedStatusCode"),
            "events": [],
            "message": result.get("message"),
            "raw": result.get("raw"),
            "latitude": result.get("latitude"),
            "longitude": result.get("longitude"),
        }


def _float(v: Any) -> float | None:
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None
