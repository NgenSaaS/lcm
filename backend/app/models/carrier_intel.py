"""Carrier intel persistence — subscriptions, rate cache, usage, bookings."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.database import Base
from app.models.mixins import TenantIdColumn

JsonType = JSON().with_variant(JSONB(), "postgresql")


class CarrierTrackingSubscription(Base):
    """Outbound subscribe records (Vizion reference, CargoAi AWB watch, etc.)."""

    __tablename__ = "carrier_tracking_subscriptions"
    __table_args__ = (
        UniqueConstraint("tenant_id", "provider", "external_ref", name="uq_carrier_sub_ext"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    shipment_id: Mapped[str] = mapped_column(
        ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    external_ref: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    container_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    bill_of_lading: Mapped[str | None] = mapped_column(String(64), nullable=True)
    awb_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, server_default="active")
    last_event_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_payload: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class RateQuoteCache(Base):
    """Cached indicative / live rate search snapshots (audit + TTL reuse)."""

    __tablename__ = "rate_quote_cache"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    enquiry_id: Mapped[str | None] = mapped_column(
        ForeignKey("enquiries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    quotation_id: Mapped[str | None] = mapped_column(
        ForeignKey("quotations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    request_json: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    response_json: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    quotes_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ProviderUsageLog(Base):
    """Credit / call meter for cost control (MarineTraffic, AirLabs, SeaRates, CargoAi)."""

    __tablename__ = "provider_usage_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    operation: Mapped[str] = mapped_column(String(64), nullable=False)
    units: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    shipment_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    enquiry_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    meta_json: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )


class ExternalBooking(Base):
    """Gated provider bookings (CargoAi) — never silent."""

    __tablename__ = "external_bookings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    enquiry_id: Mapped[str | None] = mapped_column(
        ForeignKey("enquiries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    quotation_id: Mapped[str | None] = mapped_column(
        ForeignKey("quotations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    shipment_id: Mapped[str | None] = mapped_column(
        ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True, index=True
    )
    external_booking_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    awb_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, server_default="requested")
    requested_by_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    request_json: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    response_json: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

