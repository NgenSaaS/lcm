"""Unit tests for multi-provider status mappers."""
from __future__ import annotations

import pytest

from app.services.carrier_tracking import map_carrier_status_to_code
from app.services.providers.airlabs import map_airlabs_status_to_code
from app.services.providers.cargoai import map_cargoai_status_to_code
from app.services.providers.vizion import extract_vizion_update, map_vizion_status_to_code

pytestmark = pytest.mark.nodb


def test_map_delivered():
    assert map_carrier_status_to_code("Delivered") == "delivered"


def test_map_in_transit():
    assert map_carrier_status_to_code("In transit to destination") == "in_transit"


def test_map_delayed():
    assert map_carrier_status_to_code("Shipment delayed - customs hold") == "delayed"


def test_map_none():
    assert map_carrier_status_to_code(None) is None
    assert map_carrier_status_to_code("") is None


def test_vizion_vessel_depart():
    assert map_vizion_status_to_code("Vessel departed POL") == "in_transit"


def test_vizion_delivered():
    assert map_vizion_status_to_code("Empty returned / delivered") == "delivered"


def test_vizion_extract_webhook():
    event = {
        "id": "ref-123",
        "payload": {
            "container_id": "MSCU1234567",
            "milestones": [
                {"description": "Gate in full", "location": "Shanghai"},
                {
                    "description": "Vessel departed",
                    "location": "CNSHA",
                    "vessel_imo": "9123456",
                    "vessel_name": "DEMO WAVE",
                    "latitude": 31.2,
                    "longitude": 121.5,
                },
            ],
        },
    }
    parsed = extract_vizion_update(event)
    assert parsed["referenceId"] == "ref-123"
    assert parsed["containerId"] == "MSCU1234567"
    assert parsed["mappedStatusCode"] == "in_transit"
    assert parsed["vesselImo"] == "9123456"
    assert parsed["latitude"] == 31.2


def test_airlabs_active():
    assert map_airlabs_status_to_code("active") == "in_transit"
    assert map_airlabs_status_to_code("landed") == "delivered"


def test_cargoai_awb():
    assert map_cargoai_status_to_code("Departed on flight") == "in_transit"
    assert map_cargoai_status_to_code("Delivered to consignee") == "delivered"
