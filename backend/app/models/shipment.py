"""Shipment tracking rows — created when an invoiced invoice is eligible for visibility."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import TenantIdColumn


class Shipment(Base):
    __tablename__ = "shipments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()

    #: Opaque identifier safe to put in URLs; immutable once assigned.
    tracking_public_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)

    client_id: Mapped[str] = mapped_column(
        ForeignKey("clients.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    invoice_id: Mapped[str] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )

    status_code: Mapped[str] = mapped_column(
        ForeignKey("lk_shipment_tracking_status.code", ondelete="RESTRICT"),
        nullable=False,
    )

    #: Denormalized from enquiry for reporting (air/sea/road/multimodal); optional.
    service_type_code: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)

    location_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Numeric(11, 7), nullable=True)
    longitude: Mapped[float | None] = mapped_column(Numeric(11, 7), nullable=True)

    last_status_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
