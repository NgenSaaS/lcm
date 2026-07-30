"""SeaRates / AirRates Logistics Explorer — indicative Get Rates (GraphQL)."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import get_settings
from app.services.providers.base import normalize_rate_quote, not_configured

_log = logging.getLogger(__name__)

SEARATES_GRAPHQL = "https://rates.searates.com/graphql"

# Minimal Get Rates query — fields vary by SeaRates plan; keep resilient parsing.
_GET_RATES_QUERY = """
query GetRates($shippingType: String!, $points: [PointInput!]!, $weight: Float, $volume: Float, $containers: [ContainerInput!]) {
  getRates(
    shippingType: $shippingType
    points: $points
    weight: $weight
    volume: $volume
    containers: $containers
  ) {
    rates {
      shippingType
      carrier { name code scac }
      total { value currency }
      transitTime
      validity
    }
  }
}
"""


class SeaRatesProvider:
    code = "searates"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.searates_enabled and (s.searates_api_key or "").strip())

    def get_rates(self, request: dict[str, Any]) -> dict[str, Any]:
        s = get_settings()
        if not s.searates_enabled:
            return not_configured(self.code, message="SEARATES_ENABLED=false")
        key = (s.searates_api_key or "").strip()
        if not key:
            return not_configured(self.code, message="Set SEARATES_API_KEY")

        shipping_type = str(request.get("shippingType") or request.get("shipping_type") or "FCL").upper()
        points = request.get("points") or []
        if len(points) < 2:
            raise ValueError("points requires at least origin and destination")

        variables: dict[str, Any] = {
            "shippingType": shipping_type,
            "points": points,
            "weight": request.get("weight"),
            "volume": request.get("volume"),
            "containers": request.get("containers"),
        }

        try:
            with httpx.Client(timeout=45.0) as client:
                r = client.post(
                    SEARATES_GRAPHQL,
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    json={"query": _GET_RATES_QUERY, "variables": variables},
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400 or data.get("errors"):
                    err = data.get("errors") or data.get("message") or r.text
                    return {
                        "provider": self.code,
                        "status": "error",
                        "quotes": [],
                        "message": str(err)[:400],
                        "raw": data,
                    }
                quotes = _parse_rates(data, shipping_type)
                return {
                    "provider": self.code,
                    "status": "ok",
                    "quotes": quotes,
                    "raw": data,
                }
        except Exception as e:
            _log.warning("SeaRates get_rates failed: %s", e)
            return {
                "provider": self.code,
                "status": "error",
                "quotes": [],
                "message": str(e),
            }


def _parse_rates(data: dict[str, Any], mode: str) -> list[dict[str, Any]]:
    root = (data.get("data") or {}).get("getRates") or {}
    rates = root.get("rates") or data.get("rates") or []
    out: list[dict[str, Any]] = []
    for row in rates if isinstance(rates, list) else []:
        if not isinstance(row, dict):
            continue
        carrier_obj = row.get("carrier") or {}
        if isinstance(carrier_obj, str):
            carrier_name = carrier_obj
        else:
            carrier_name = (
                carrier_obj.get("name") or carrier_obj.get("code") or carrier_obj.get("scac")
            )
        total = row.get("total") or row.get("price") or {}
        amount = None
        currency = "USD"
        if isinstance(total, dict):
            amount = total.get("value") or total.get("amount")
            currency = str(total.get("currency") or currency)
        elif isinstance(total, (int, float)):
            amount = float(total)
        transit = row.get("transitTime") or row.get("transit_days") or row.get("transitDays")
        try:
            transit_i = int(transit) if transit is not None else None
        except (TypeError, ValueError):
            transit_i = None
        try:
            amount_f = float(amount) if amount is not None else None
        except (TypeError, ValueError):
            amount_f = None
        out.append(
            normalize_rate_quote(
                provider="searates",
                mode=str(row.get("shippingType") or mode),
                carrier=str(carrier_name) if carrier_name else None,
                total_amount=amount_f,
                currency=currency,
                transit_days=transit_i,
                raw=row,
            )
        )
    return out
