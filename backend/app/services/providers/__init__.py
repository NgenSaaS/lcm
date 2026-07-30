"""Provider registry — track / rate / position / subscribe facades."""
from __future__ import annotations

from typing import Any

from app.services.providers.airlabs import AirLabsProvider
from app.services.providers.cargoai import CargoAiProvider
from app.services.providers.dhl import DhlProvider
from app.services.providers.fedex import FedExProvider
from app.services.providers.marinetraffic import MarineTrafficProvider
from app.services.providers.searates import SeaRatesProvider
from app.services.providers.vizion import VizionProvider

_fedex = FedExProvider()
_dhl = DhlProvider()
_vizion = VizionProvider()
_searates = SeaRatesProvider()
_mt = MarineTrafficProvider()
_airlabs = AirLabsProvider()
_cargoai = CargoAiProvider()

TRACK_PROVIDERS: dict[str, Any] = {
    "fedex": _fedex,
    "fx": _fedex,
    "dhl": _dhl,
    "vizion": _vizion,
    "airlabs": _airlabs,
    "cargoai": _cargoai,
}

RATE_PROVIDERS: dict[str, Any] = {
    "searates": _searates,
    "cargoai": _cargoai,
}

POSITION_PROVIDERS: dict[str, Any] = {
    "marinetraffic": _mt,
    "airlabs": _airlabs,
}

SUBSCRIBE_PROVIDERS: dict[str, Any] = {
    "vizion": _vizion,
}


def get_track_provider(code: str) -> Any:
    key = (code or "").strip().lower()
    p = TRACK_PROVIDERS.get(key)
    if not p:
        raise ValueError(f"Unknown track provider: {code}")
    return p


def get_rate_provider(code: str) -> Any:
    key = (code or "").strip().lower()
    p = RATE_PROVIDERS.get(key)
    if not p:
        raise ValueError(f"Unknown rate provider: {code}")
    return p


def get_position_provider(code: str) -> Any:
    key = (code or "").strip().lower()
    p = POSITION_PROVIDERS.get(key)
    if not p:
        raise ValueError(f"Unknown position provider: {code}")
    return p


def provider_status_summary() -> list[dict[str, Any]]:
    """Ops snapshot — which providers have keys / flags on."""
    rows = [
        ("fedex", _fedex, "track"),
        ("dhl", _dhl, "track"),
        ("vizion", _vizion, "subscribe"),
        ("searates", _searates, "rates"),
        ("marinetraffic", _mt, "position"),
        ("airlabs", _airlabs, "position"),
        ("cargoai", _cargoai, "rates"),
    ]
    out = []
    for code, prov, kind in rows:
        out.append(
            {
                "code": code,
                "kind": kind,
                "configured": bool(prov.is_configured()),
            }
        )
    return out
