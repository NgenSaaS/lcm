"""Provider registry + not_configured stubs (no live HTTP)."""
from __future__ import annotations

import pytest

from app.services.providers import get_rate_provider, get_track_provider, provider_status_summary
from app.services.providers.searates import SeaRatesProvider
from app.services.providers.vizion import VizionProvider

pytestmark = pytest.mark.nodb


def test_fedex_track_not_configured(monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "fedex_client_id", "")
    monkeypatch.setattr(s, "fedex_client_secret", "")
    result = get_track_provider("fedex").track("123456789012")
    assert result["status"] == "not_configured"


def test_searates_not_configured(monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "searates_enabled", True)
    monkeypatch.setattr(s, "searates_api_key", "")
    result = SeaRatesProvider().get_rates(
        {
            "shippingType": "FCL",
            "points": [{"code": "CNSHA"}, {"code": "NLRTM"}],
        }
    )
    assert result["status"] == "not_configured"


def test_vizion_disabled(monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "vizion_enabled", False)
    monkeypatch.setattr(s, "vizion_api_key", "x")
    assert VizionProvider().is_configured() is False


def test_provider_status_summary_shape():
    rows = provider_status_summary()
    codes = {r["code"] for r in rows}
    assert "fedex" in codes
    assert "vizion" in codes
    assert "searates" in codes
    assert "cargoai" in codes


def test_rate_provider_unknown():
    try:
        get_rate_provider("nope")
        assert False, "expected ValueError"
    except ValueError:
        pass
