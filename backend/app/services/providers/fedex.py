"""FedEx TrackProvider — OAuth + trackingnumbers API."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import not_configured

_log = logging.getLogger(__name__)


class FedExProvider:
    code = "fedex"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool((s.fedex_client_id or "").strip() and (s.fedex_client_secret or "").strip())

    def track(self, tracking_number: str, **_kwargs: Any) -> dict[str, Any]:
        s = get_settings()
        if not getattr(s, "fedex_enabled", True):
            return not_configured(self.code, message="FEDEX_ENABLED=false")
        cid = (s.fedex_client_id or "").strip()
        secret = (s.fedex_client_secret or "").strip()
        if not (cid and secret):
            return not_configured(
                self.code,
                message="Set FEDEX_CLIENT_ID / FEDEX_CLIENT_SECRET for live tracking",
            )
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
                        "provider": self.code,
                        "carrier": self.code,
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
                    "provider": self.code,
                    "carrier": self.code,
                    "trackingNumber": tracking_number,
                    "status": "ok" if tr.status_code < 400 else "error",
                    "statusDetail": detail,
                    "raw": data,
                    "events": [],
                }
        except Exception as e:
            _log.warning("FedEx track failed: %s", e)
            return {
                "provider": self.code,
                "carrier": self.code,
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
