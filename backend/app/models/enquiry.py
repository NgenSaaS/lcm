"""Normalized ``enquiries`` table plus child tables (cargo lines, line items, pricing rows, etc.)."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    PrimaryKeyConstraint,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.mixins import TenantIdColumn


class Enquiry(Base):
    __tablename__ = "enquiries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()

    # Display / classification
    enquiry_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    inquiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    enquiry_template: Mapped[str | None] = mapped_column(Text, nullable=True)
    service_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_service_type.code", ondelete="RESTRICT"), nullable=True, index=True
    )
    shipment_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_shipment_type.code", ondelete="RESTRICT"), nullable=True, index=True
    )
    mode_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_mode_type.code", ondelete="RESTRICT"), nullable=True
    )
    incoterm_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_incoterm.code", ondelete="RESTRICT"), nullable=True
    )
    priority_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_priority.code", ondelete="RESTRICT"), nullable=True
    )
    status_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_enquiry_status.code", ondelete="RESTRICT"), nullable=True, index=True
    )
    enquiry_source_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_enquiry_source.code", ondelete="RESTRICT"), nullable=True
    )
    sales_channel: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Customer / client linkage
    client_id: Mapped[str | None] = mapped_column(
        ForeignKey("clients.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    customer_company_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    contact_person: Mapped[str | None] = mapped_column(Text, nullable=True)
    contact_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    gst_tax_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    customer_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_customer_type.code", ondelete="RESTRICT"), nullable=True
    )

    # Origin / destination
    origin_country_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_country.code", ondelete="RESTRICT"), nullable=True
    )
    origin_state: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin_city: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin_port_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    pickup_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    pickup_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_pickup_delivery_type.code", ondelete="RESTRICT"), nullable=True
    )
    dest_country_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_country.code", ondelete="RESTRICT"), nullable=True
    )
    dest_state: Mapped[str | None] = mapped_column(Text, nullable=True)
    dest_city: Mapped[str | None] = mapped_column(Text, nullable=True)
    dest_port_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    delivery_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    delivery_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_pickup_delivery_type.code", ondelete="RESTRICT"), nullable=True
    )

    # Cargo
    commodity_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    hs_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    cargo_category_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_cargo_category.code", ondelete="RESTRICT"), nullable=True
    )
    packaging_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_packaging_type.code", ondelete="RESTRICT"), nullable=True
    )
    num_packages: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dim_length_cm: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    dim_width_cm: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    dim_height_cm: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    gross_weight_kg: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    gross_weight_tons: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    net_weight_kg: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    weight_per_package_kg: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    volume_cbm: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    dimensions_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    cargo_readiness: Mapped[str | None] = mapped_column(Text, nullable=True)
    enquiry_remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    required_schedule: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Compliance / hazardous
    dangerous_goods: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    un_number: Mapped[str | None] = mapped_column(Text, nullable=True)
    imo_class: Mapped[str | None] = mapped_column(Text, nullable=True)
    temp_control_required: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    temp_range: Mapped[str | None] = mapped_column(Text, nullable=True)
    insurance_required: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    customs_clearance_origin: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    customs_clearance_destination: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    special_handling: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Air-mode specifics
    air_chargeable_weight_kg: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    air_iata_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    air_preferred_airline: Mapped[str | None] = mapped_column(Text, nullable=True)
    air_transit_time_req: Mapped[str | None] = mapped_column(Text, nullable=True)
    air_awb_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_air_awb_type.code", ondelete="RESTRICT"), nullable=True
    )

    # Sea-mode specifics
    sea_container_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_sea_container_type.code", ondelete="RESTRICT"), nullable=True
    )
    sea_container_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sea_load_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    sea_shipping_line_preference: Mapped[str | None] = mapped_column(Text, nullable=True)
    sea_free_days_required: Mapped[str | None] = mapped_column(Text, nullable=True)
    sea_port_cutoff_date: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Road-mode specifics
    road_vehicle_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    road_load_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    road_route_preference: Mapped[str | None] = mapped_column(Text, nullable=True)
    road_transit_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    road_toll_permit_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Schedule
    ready_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    pickup_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    expected_delivery_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    deadline_sla: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Commercial
    target_budget: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    currency_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_currency.code", ondelete="RESTRICT"), nullable=True
    )
    payment_terms: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_collect_mode_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_payment_collect_mode.code", ondelete="RESTRICT"), nullable=True
    )

    # Attachment flags
    attach_has_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    attach_has_packing_list: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    attach_has_msds: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    attach_other_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Internal / sales
    sales_person_assigned: Mapped[str | None] = mapped_column(Text, nullable=True)
    assigned_sales_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    branch_location: Mapped[str | None] = mapped_column(Text, nullable=True)
    internal_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    follow_up_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    enquiry_received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    quote_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Linked entity ids (loose; only quotation has an FK target table)
    linked_quotation_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    linked_booking_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    linked_shipment_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    linked_invoice_id: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Free-form
    assigned_to: Mapped[str | None] = mapped_column(Text, nullable=True)

    # FreightDesk-specific
    route_pol_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    route_pod_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    enquiry_valid_until: Mapped[str | None] = mapped_column(Text, nullable=True)
    declared_value_usd: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    cargo_lines: Mapped[list["EnquiryCargoLine"]] = relationship(
        back_populates="enquiry", cascade="all, delete-orphan", order_by="EnquiryCargoLine.position"
    )
    line_items: Mapped[list["EnquiryLineItem"]] = relationship(
        back_populates="enquiry", cascade="all, delete-orphan", order_by="EnquiryLineItem.position"
    )
    pricing_users: Mapped[list["EnquiryPricingUser"]] = relationship(
        back_populates="enquiry", cascade="all, delete-orphan"
    )
    service_tags: Mapped[list["EnquiryServiceTag"]] = relationship(
        back_populates="enquiry", cascade="all, delete-orphan"
    )
    pricing_quotes: Mapped[list["EnquiryPricingQuote"]] = relationship(
        back_populates="enquiry", cascade="all, delete-orphan"
    )


class EnquiryCargoLine(Base):
    __tablename__ = "enquiry_cargo_lines"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    enquiry_id: Mapped[str] = mapped_column(
        ForeignKey("enquiries.id", ondelete="CASCADE"), nullable=False, index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    packaging_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_packaging_type.code", ondelete="RESTRICT"), nullable=True
    )
    quantity: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    gross_weight_kg: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    volume_cbm: Mapped[float | None] = mapped_column(Numeric(14, 3), nullable=True)
    dimensions_cm: Mapped[str | None] = mapped_column(Text, nullable=True)

    enquiry: Mapped["Enquiry"] = relationship(back_populates="cargo_lines")


class EnquiryLineItem(Base):
    __tablename__ = "enquiry_line_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    enquiry_id: Mapped[str] = mapped_column(
        ForeignKey("enquiries.id", ondelete="CASCADE"), nullable=False, index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    description: Mapped[str] = mapped_column(Text, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    enquiry: Mapped["Enquiry"] = relationship(back_populates="line_items")
    pricing_users: Mapped[list["EnquiryLineItemPricingUser"]] = relationship(
        back_populates="line_item", cascade="all, delete-orphan"
    )


class EnquiryLineItemPricingUser(Base):
    __tablename__ = "enquiry_line_item_pricing_users"
    __table_args__ = (PrimaryKeyConstraint("line_item_id", "user_id"),)

    tenant_id: Mapped[str] = TenantIdColumn()
    line_item_id: Mapped[str] = mapped_column(
        ForeignKey("enquiry_line_items.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )

    line_item: Mapped["EnquiryLineItem"] = relationship(back_populates="pricing_users")


class EnquiryPricingUser(Base):
    """Top-level enquiry assignedPricingUserIds — pricing users assigned to the whole enquiry."""

    __tablename__ = "enquiry_pricing_users"
    __table_args__ = (PrimaryKeyConstraint("enquiry_id", "user_id"),)

    tenant_id: Mapped[str] = TenantIdColumn()
    enquiry_id: Mapped[str] = mapped_column(
        ForeignKey("enquiries.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )

    enquiry: Mapped["Enquiry"] = relationship(back_populates="pricing_users")


class EnquiryServiceTag(Base):
    """FreightDesk additionalServiceTags (free-form chip labels, not FK-validated)."""

    __tablename__ = "enquiry_service_tags"
    __table_args__ = (PrimaryKeyConstraint("enquiry_id", "tag"),)

    tenant_id: Mapped[str] = TenantIdColumn()
    enquiry_id: Mapped[str] = mapped_column(
        ForeignKey("enquiries.id", ondelete="CASCADE"), nullable=False
    )
    tag: Mapped[str] = mapped_column(String(128), nullable=False)

    enquiry: Mapped["Enquiry"] = relationship(back_populates="service_tags")


class EnquiryPricingQuote(Base):
    """Per (user, line_item) ordered list of price rows (replaces ``pricingByUser`` JSON map)."""

    __tablename__ = "enquiry_pricing_quotes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    enquiry_id: Mapped[str] = mapped_column(
        ForeignKey("enquiries.id", ondelete="CASCADE"), nullable=False, index=True
    )
    line_item_id: Mapped[str] = mapped_column(
        ForeignKey("enquiry_line_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    label: Mapped[str | None] = mapped_column(Text, nullable=True)
    amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")
    currency_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_currency.code", ondelete="RESTRICT"), nullable=True
    )

    enquiry: Mapped["Enquiry"] = relationship(back_populates="pricing_quotes")
