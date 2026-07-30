"""CargoAi CargoCONNECT — schedules, rates, AWB track, gated book."""
from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import re
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import normalize_rate_quote, not_configured

_log = logging.getLogger(__name__)

CARGOAI_API_BASE = "https://connect.cargoai.co"

_STATUS_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"deliver|arrived|consignee", re.I), "delivered"),
    (re.compile(r"delay|hold|customs|exception", re.I), "delayed"),
    (re.compile(r"depart|transit|flight|airborne", re.I), "in_transit"),
    (re.compile(r"accept|received|booked|manifest", re.I), "loaded"),
    (re.compile(r"creat|label|book", re.I), "to_be_picked_up"),
]


def map_cargoai_status_to_code(raw: str | None) -> str | None:
    if not raw:
        return None
    for pattern, code in _STATUS_RULES:
        if pattern.search(str(raw)):
            return code
    return None


class CargoAiProvider:
    code = "cargoai"

    def is_configured(self) -> bool:
        s = get_settings()
        if not s.cargoai_enabled:
            return False
        return bool(
            (s.cargoai_api_key or "").strip()
            or ((s.cargoai_client_id or "").strip() and (s.cargoai_client_secret or "").strip())
        )

    def _auth_headers(self) -> dict[str, str]:
        s = get_settings()
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        key = (s.cargoai_api_key or "").strip()
        if key:
            headers["Authorization"] = f"Bearer {key}"
            return headers
        cid = (s.cargoai_client_id or "").strip()
        secret = (s.cargoai_client_secret or "").strip()
        if cid and secret:
            token = base64.b64encode(f"{cid}:{secret}".encode()).decode()
            headers["Authorization"] = f"Basic {token}"
        return headers

    def get_schedules(self, request: dict[str, Any]) -> dict[str, Any]:
        if not self.is_configured():
            return not_configured(self.code, message="Set CARGOAI_* credentials")
        origin = request.get("origin") or request.get("depIata")
        dest = request.get("destination") or request.get("arrIata")
        if not origin or not dest:
            raise ValueError("origin and destination IATA required")
        try:
            with httpx.Client(timeout=40.0) as client:
                r = client.post(
                    f"{CARGOAI_API_BASE}/api/v1/schedules/search",
                    headers=self._auth_headers(),
                    json={
                        "origin": str(origin).upper(),
                        "destination": str(dest).upper(),
                        "departureDate": request.get("departureDate") or request.get("departure_date"),
                        "weight": request.get("weight"),
                        "volume": request.get("volume"),
                    },
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "status": "error",
                        "schedules": [],
                        "message": str(data.get("message") or data.get("error") or r.text)[:300],
                        "raw": data,
                    }
                schedules = data.get("schedules") or data.get("data") or data.get("results") or []
                return {
                    "provider": self.code,
                    "status": "ok",
                    "schedules": schedules if isinstance(schedules, list) else [],
                    "raw": data,
                }
        except Exception as e:
            _log.warning("CargoAi schedules failed: %s", e)
            return {"provider": self.code, "status": "error", "schedules": [], "message": str(e)}

    def get_rates(self, request: dict[str, Any]) -> dict[str, Any]:
        if not self.is_configured():
            return not_configured(self.code, message="Set CARGOAI_* credentials")
        try:
            with httpx.Client(timeout=45.0) as client:
                r = client.post(
                    f"{CARGOAI_API_BASE}/api/v1/quotes/search",
                    headers=self._auth_headers(),
                    json={
                        "origin": str(request.get("origin") or "").upper(),
                        "destination": str(request.get("destination") or "").upper(),
                        "departureDate": request.get("departureDate") or request.get("departure_date"),
                        "weight": request.get("weight"),
                        "volume": request.get("volume"),
                        "pieces": request.get("pieces"),
                    },
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "status": "error",
                        "quotes": [],
                        "message": str(data.get("message") or data.get("error") or r.text)[:300],
                        "raw": data,
                    }
                quotes = _parse_quotes(data)
                return {"provider": self.code, "status": "ok", "quotes": quotes, "raw": data}
        except Exception as e:
            _log.warning("CargoAi rates failed: %s", e)
            return {"provider": self.code, "status": "error", "quotes": [], "message": str(e)}

    def track(self, tracking_number: str, **_kwargs: Any) -> dict[str, Any]:
        """AWB track & trace."""
        if not self.is_configured():
            return not_configured(self.code, message="Set CARGOAI_* credentials")
        awb = tracking_number.strip()
        try:
            with httpx.Client(timeout=30.0) as client:
                r = client.get(
                    f"{CARGOAI_API_BASE}/api/v1/track/{awb}",
                    headers=self._auth_headers(),
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "carrier": self.code,
                        "trackingNumber": awb,
                        "status": "error",
                        "events": [],
                        "message": str(data.get("message") or r.text)[:300],
                    }
                events = data.get("events") or data.get("milestones") or []
                latest = ""
                if isinstance(events, list) and events:
                    e0 = events[-1] if isinstance(events[-1], dict) else {}
                    latest = str(e0.get("description") or e0.get("status") or e0.get("code") or "")
                if not latest:
                    latest = str(data.get("status") or data.get("currentStatus") or "")
                return {
                    "provider": self.code,
                    "carrier": self.code,
                    "trackingNumber": awb,
                    "status": "ok",
                    "statusDetail": latest,
                    "mappedStatusCode": map_cargoai_status_to_code(latest),
                    "events": events if isinstance(events, list) else [],
                    "raw": data,
                }
        except Exception as e:
            _log.warning("CargoAi track failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "trackingNumber": awb,
                "events": [],
                "message": str(e),
            }

    def book(self, request: dict[str, Any]) -> dict[str, Any]:
        """Explicit staff-confirmed booking — never call silently from UI."""
        if not self.is_configured():
            return not_configured(self.code, message="Set CARGOAI_* credentials")
        if not request.get("confirm"):
            raise ValueError("confirm=true required for CargoAi booking")
        quote_id = request.get("quoteId") or request.get("quote_id")
        if not quote_id:
            raise ValueError("quoteId is required")
        try:
            with httpx.Client(timeout=45.0) as client:
                r = client.post(
                    f"{CARGOAI_API_BASE}/api/v1/bookings",
                    headers=self._auth_headers(),
                    json={
                        "quoteId": quote_id,
                        "reference": request.get("reference"),
                        "notes": request.get("notes"),
                    },
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {
                        "provider": self.code,
                        "status": "error",
                        "message": str(data.get("message") or r.text)[:300],
                        "raw": data,
                    }
                booking_id = data.get("id") or data.get("bookingId") or data.get("booking_id")
                return {
                    "provider": self.code,
                    "status": "ok",
                    "bookingId": str(booking_id) if booking_id else None,
                    "awbNumber": data.get("awb") or data.get("awbNumber"),
                    "raw": data,
                }
        except Exception as e:
            _log.warning("CargoAi book failed: %s", e)
            return {"provider": self.code, "status": "error", "message": str(e)}


def _parse_quotes(data: dict[str, Any]) -> list[dict[str, Any]]:
    rows = data.get("quotes") or data.get("rates") or data.get("data") or []
    out: list[dict[str, Any]] = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        carrier = row.get("airline") or row.get("carrier") or row.get("carrierName")
        if isinstance(carrier, dict):
            carrier = carrier.get("name") or carrier.get("code")
        total = row.get("total") or row.get("price") or row.get("amount")
        currency = "USD"
        amount = None
        if isinstance(total, dict):
            amount = total.get("value") or total.get("amount")
            currency = str(total.get("currency") or currency)
        elif isinstance(total, (int, float)):
            amount = float(total)
        try:
            amount_f = float(amount) if amount is not None else None
        except (TypeError, ValueError):
            amount_f = None
        transit = row.get("transitDays") or row.get("transit_days")
        try:
            transit_i = int(transit) if transit is not None else None
        except (TypeError, ValueError):
            transit_i = None
        out.append(
            normalize_rate_quote(
                provider="cargoai",
                mode="AIR",
                carrier=str(carrier) if carrier else None,
                total_amount=amount_f,
                currency=currency,
                transit_days=transit_i,
                raw=row,
                label=str(row.get("label") or carrier or "CargoAi quote"),
            )
        )
        # Attach quote id for gated book
        if out and (row.get("id") or row.get("quoteId")):
            out[-1]["quoteId"] = str(row.get("id") or row.get("quoteId"))
    return out


def verify_cargoai_hmac(body: bytes, signature: str | None, secret: str) -> bool:
    if not secret or not signature:
        return False
    digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    sig = signature.strip()
    if sig.lower().startswith("sha256="):
        sig = sig.split("=", 1)[1].strip()
    return hmac.compare_digest(digest, sig)
