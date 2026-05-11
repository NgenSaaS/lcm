"""Shipment tracking API schemas."""
from __future__ import annotations

from pydantic import Field

from app.schemas.common import OptFloat, OptStr, StrictCamelModel


class ShipmentPatch(StrictCamelModel):
    """Admin updates — manual status / location."""

    status_code: OptStr = Field(default=None, description="lk_shipment_tracking_status code")
    location_label: OptStr = None
    latitude: OptFloat = None
    longitude: OptFloat = None
