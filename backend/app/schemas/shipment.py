"""Shipment tracking API schemas."""
from __future__ import annotations

from pydantic import Field

from app.schemas.common import OptFloat, OptStr, StrictCamelModel


class ShipmentPatch(StrictCamelModel):
    """Admin updates — manual status / location / carrier intel refs."""

    status_code: OptStr = Field(default=None, description="lk_shipment_tracking_status code")
    location_label: OptStr = None
    latitude: OptFloat = None
    longitude: OptFloat = None
    carrier_code: OptStr = None
    tracking_number: OptStr = None
    container_id: OptStr = None
    bill_of_lading: OptStr = None
    awb_number: OptStr = None
    vessel_imo: OptStr = None
    vessel_mmsi: OptStr = None
    vessel_name: OptStr = None
    flight_iata: OptStr = None
    flight_number: OptStr = None
    dep_iata: OptStr = None
    arr_iata: OptStr = None
