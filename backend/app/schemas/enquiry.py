"""Strict enquiry request schemas (parent + nested children)."""
from __future__ import annotations

from typing import Any

from pydantic import Field, model_validator

from app.schemas.common import (
    OptDate,
    OptDateTime,
    OptFloat,
    OptInt,
    OptStr,
    StrictCamelModel,
    YesNoBool,
)


class CargoLineWrite(StrictCamelModel):
    id: OptStr = None
    description: OptStr = None
    packaging_type: OptStr = None
    quantity: OptFloat = None
    gross_weight_kg: OptFloat = None
    volume_cbm: OptFloat = None
    dimensions_cm: OptStr = None


class LineItemWrite(StrictCamelModel):
    id: OptStr = None
    description: str = Field(..., min_length=1, max_length=500)
    quantity: int = 1
    assigned_pricing_user_ids: list[str] = Field(default_factory=list)


class PricingQuoteRow(StrictCamelModel):
    id: OptStr = None
    label: OptStr = None
    amount: float = 0
    currency: OptStr = None


class EnquiryWrite(StrictCamelModel):
    """Schema for both create and replace operations on an ``Enquiry`` row."""

    id: OptStr = None
    enquiry_id: OptStr = None
    inquiry_date: OptDate = None
    enquiry_template: OptStr = None
    service_type: OptStr = None
    shipment_type: OptStr = None
    mode_type: OptStr = None
    incoterms: OptStr = None
    priority: OptStr = None
    status: OptStr = None
    source: OptStr = None
    sales_channel: OptStr = None

    client_id: str = Field(..., min_length=1)
    customer_company_name: OptStr = None
    contact_person: OptStr = None
    contact_email: OptStr = None
    contact_phone: OptStr = None
    gst_tax_id: OptStr = None
    customer_type: OptStr = None

    origin_country: OptStr = None
    origin_state: OptStr = None
    origin_city: OptStr = None
    origin_port_code: OptStr = None
    pickup_address: OptStr = None
    pickup_type: OptStr = None
    dest_country: OptStr = None
    dest_state: OptStr = None
    dest_city: OptStr = None
    dest_port_code: OptStr = None
    delivery_address: OptStr = None
    delivery_type: OptStr = None

    commodity_description: OptStr = None
    hs_code: OptStr = None
    cargo_category: OptStr = None
    packaging_type: OptStr = None
    num_packages: OptInt = None
    dim_length_cm: OptFloat = None
    dim_width_cm: OptFloat = None
    dim_height_cm: OptFloat = None
    gross_weight_kg: OptFloat = None
    gross_weight_tons: OptFloat = None
    net_weight_kg: OptFloat = None
    weight_per_package_kg: OptFloat = None
    volume_cbm: OptFloat = None
    dimensions_description: OptStr = None
    cargo_readiness: OptStr = None
    enquiry_remarks: OptStr = None
    required_schedule: OptStr = None

    dangerous_goods: YesNoBool = False
    un_number: OptStr = None
    imo_class: OptStr = None
    temp_control_required: YesNoBool = False
    temp_range: OptStr = None
    insurance_required: YesNoBool = False
    customs_clearance_origin: YesNoBool = False
    customs_clearance_destination: YesNoBool = False
    special_handling: OptStr = None

    air_chargeable_weight_kg: OptFloat = None
    air_iata_code: OptStr = None
    air_preferred_airline: OptStr = None
    air_transit_time_req: OptStr = None
    air_awb_type: OptStr = None

    sea_container_type: OptStr = None
    sea_container_count: OptInt = None
    sea_load_type: OptStr = None
    sea_shipping_line_preference: OptStr = None
    sea_free_days_required: OptStr = None
    sea_port_cutoff_date: OptStr = None

    road_vehicle_type: OptStr = None
    road_load_type: OptStr = None
    road_route_preference: OptStr = None
    road_transit_days: OptInt = None
    road_toll_permit_notes: OptStr = None

    ready_date: OptStr = None
    pickup_date: OptStr = None
    expected_delivery_date: OptStr = None
    deadline_sla: OptStr = None

    target_budget: OptFloat = None
    currency: OptStr = None
    payment_terms: OptStr = None
    payment_collect_mode: OptStr = None

    attach_has_invoice: bool = False
    attach_has_packing_list: bool = False
    attach_has_msds: bool = False
    attach_other_notes: OptStr = None

    sales_person_assigned: OptStr = None
    assigned_sales_user_id: OptStr = None
    branch_location: OptStr = None
    internal_notes: OptStr = None
    follow_up_date: OptStr = None
    enquiry_received_at: OptDateTime = None
    quote_sent_at: OptDateTime = None

    linked_quotation_id: OptStr = None
    linked_booking_id: OptStr = None
    linked_shipment_id: OptStr = None
    linked_invoice_id: OptStr = None
    assigned_to: OptStr = None

    route_pol_text: OptStr = None
    route_pod_text: OptStr = None
    enquiry_valid_until: OptStr = None
    declared_value_usd: OptFloat = None

    cargo_lines: list[CargoLineWrite] = Field(default_factory=list)
    line_items: list[LineItemWrite] = Field(default_factory=list)
    assigned_pricing_user_ids: list[str] = Field(default_factory=list)
    additional_service_tags: list[str] = Field(default_factory=list)
    pricing_by_user: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _check_required_lines(self) -> "EnquiryWrite":
        commodity = (self.commodity_description or "").strip()
        cargo_descs = [(c.description or "").strip() for c in self.cargo_lines]
        cargo_has_desc = any(cargo_descs)
        if not commodity and not cargo_has_desc:
            raise ValueError(
                "commodityDescription or at least one cargoLines[].description is required"
            )
        if not self.line_items or not (self.line_items[0].description or "").strip():
            raise ValueError("at least one lineItem with description is required")
        return self
