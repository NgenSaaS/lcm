"""Pure unit tests for carrier status mapping (no app bootstrap)."""
from __future__ import annotations

from app.services.carrier_tracking import map_carrier_status_to_code


def test_map_delivered():
    assert map_carrier_status_to_code("Delivered") == "delivered"


def test_map_in_transit():
    assert map_carrier_status_to_code("In transit to destination") == "in_transit"


def test_map_delayed():
    assert map_carrier_status_to_code("Shipment delayed - customs hold") == "delayed"


def test_map_none():
    assert map_carrier_status_to_code(None) is None
    assert map_carrier_status_to_code("") is None
