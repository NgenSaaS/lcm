"""DHL TrackProvider — track/shipments API."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import not_configured

_log = logging.getLogger(__name__)


class DhlProvider:
    code = "dhl"

    def is_configured(self) -> bool:
        return bool((get_settings().dhl_api_key or "").strip())

    def track(self, tracking_number: str, **_kwargs: Any) -> dict[str, Any]:
        s = get_settings()
        if not getattr(s, "dhl_enabled", True):
            return not_configured(self.code, message="DHL_ENABLED=false")
        key = (s.dhl_api_key or "").strip()
        if not key:
            return not_configured(self.code, message="Set DHL_API_KEY for live tracking")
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
                    "provider": self.code,
                    "carrier": self.code,
                    "trackingNumber": tracking_number,
                    "status": "ok" if r.status_code < 400 else "error",
                    "statusDetail": detail,
                    "raw": data,
                    "events": [],
                }
        except Exception as e:
            _log.warning("DHL track failed: %s", e)
            return {
                "provider": self.code,
                "carrier": self.code,
                "trackingNumber": tracking_number,
                "status": "error",
                "events": [],
                "message": str(e),
            }


def _dhl_status_detail(data: dict[str, Any]) -> str:
    try:
        shipments = data.get("shipments") or []
        if not shipments:
            return ""
        status = shipments[0].get("status") or {}
        return str(status.get("description") or status.get("statusCode") or "")
    except Exception:
        return ""
