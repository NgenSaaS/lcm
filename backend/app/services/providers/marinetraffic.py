"""MarineTraffic AIS — single-vessel position by IMO/MMSI (credit-metered)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import not_configured

_log = logging.getLogger(__name__)


class MarineTrafficProvider:
    code = "marinetraffic"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.marinetraffic_enabled and (s.marinetraffic_api_key or "").strip())

    def get_position(
        self,
        *,
        vessel_imo: str | None = None,
        vessel_mmsi: str | None = None,
        **_kwargs: Any,
    ) -> dict[str, Any]:
        s = get_settings()
        if not s.marinetraffic_enabled:
            return not_configured(self.code, message="MARINETRAFFIC_ENABLED=false")
        key = (s.marinetraffic_api_key or "").strip()
        if not key:
            return not_configured(self.code, message="Set MARINETRAFFIC_API_KEY")

        imo = (vessel_imo or "").strip()
        mmsi = (vessel_mmsi or "").strip()
        if not imo and not mmsi:
            raise ValueError("vessel_imo or vessel_mmsi is required")

        # exportvessel — timespan minutes; protocol jsono
        path_parts = [f"https://services.marinetraffic.com/api/exportvessel/{key}", "protocol:jsono"]
        if imo:
            path_parts.append(f"imo:{imo}")
        if mmsi:
            path_parts.append(f"mmsi:{mmsi}")
        path_parts.append("timespan:60")
        url = "/".join(path_parts)

        try:
            with httpx.Client(timeout=30.0) as client:
                r = client.get(url)
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "status": "error",
                        "message": str(data)[:300] if data else r.text[:300],
                        "raw": data,
                    }
                row = _first_vessel_row(data)
                if not row:
                    return {
                        "provider": self.code,
                        "status": "ok",
                        "latitude": None,
                        "longitude": None,
                        "message": "No vessel position returned",
                        "raw": data,
                    }
                lat = _float(row.get("LAT") or row.get("lat") or row.get("latitude"))
                lon = _float(row.get("LON") or row.get("lon") or row.get("longitude"))
                return {
                    "provider": self.code,
                    "status": "ok",
                    "latitude": lat,
                    "longitude": lon,
                    "vesselName": row.get("SHIPNAME") or row.get("shipname") or row.get("vessel_name"),
                    "vesselImo": str(row.get("IMO") or row.get("imo") or imo or "") or None,
                    "vesselMmsi": str(row.get("MMSI") or row.get("mmsi") or mmsi or "") or None,
                    "positionAt": datetime.now(timezone.utc).isoformat(),
                    "raw": data,
                }
        except Exception as e:
            _log.warning("MarineTraffic position failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "message": str(e),
            }


def _first_vessel_row(data: Any) -> dict[str, Any] | None:
    if isinstance(data, list) and data:
        first = data[0]
        return first if isinstance(first, dict) else None
    if isinstance(data, dict):
        for key in ("DATA", "data", "vessels"):
            inner = data.get(key)
            if isinstance(inner, list) and inner and isinstance(inner[0], dict):
                return inner[0]
        if any(k in data for k in ("LAT", "lat", "latitude", "LON", "lon")):
            return data
    return None


def _float(v: Any) -> float | None:
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None
