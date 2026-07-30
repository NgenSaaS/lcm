"""Provider protocols and shared DTOs for carrier intel (rates + visibility)."""
from __future__ import annotations

from typing import Any, Protocol, runtime_checkable


@runtime_checkable
class TrackProvider(Protocol):
    """Parcel / container / AWB tracking."""

    code: str

    def is_configured(self) -> bool: ...

    def track(self, tracking_number: str, **kwargs: Any) -> dict[str, Any]: ...


@runtime_checkable
class RateProvider(Protocol):
    """Indicative or live freight rate search."""

    code: str

    def is_configured(self) -> bool: ...

    def get_rates(self, request: dict[str, Any]) -> dict[str, Any]: ...


@runtime_checkable
class PositionProvider(Protocol):
    """Vessel AIS or flight position enrichment."""

    code: str

    def is_configured(self) -> bool: ...

    def get_position(self, **kwargs: Any) -> dict[str, Any]: ...


@runtime_checkable
class SubscribeProvider(Protocol):
    """Webhook-backed subscription (Vizion, CargoAi track)."""

    code: str

    def is_configured(self) -> bool: ...

    def subscribe(self, **kwargs: Any) -> dict[str, Any]: ...


def not_configured(provider: str, *, message: str | None = None) -> dict[str, Any]:
    return {
        "provider": provider,
        "status": "not_configured",
        "events": [],
        "message": message or f"Set credentials for {provider}",
    }


def normalize_rate_quote(
    *,
    provider: str,
    mode: str,
    carrier: str | None,
    total_amount: float | None,
    currency: str | None,
    transit_days: int | None = None,
    raw: dict[str, Any] | None = None,
    label: str | None = None,
) -> dict[str, Any]:
    """Shared RateQuote DTO used by SeaRates and CargoAi."""
    return {
        "provider": provider,
        "mode": mode,
        "carrier": carrier,
        "label": label or carrier or provider,
        "totalAmount": total_amount,
        "currency": currency or "USD",
        "transitDays": transit_days,
        "raw": raw or {},
    }
