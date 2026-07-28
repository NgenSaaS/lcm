"""Partner-led customs jobs (ICEGATE/CHA handoff — not native filing)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import TenantIdColumn


CUSTOMS_JOB_STATUSES = (
    "draft",
    "handed_off",
    "filed",
    "assessed",
    "cleared",
    "held",
    "cancelled",
)
CUSTOMS_DIRECTIONS = ("import", "export")
CUSTOMS_PROVIDERS = ("manual", "generic_webhook")


class CustomsJob(Base):
    __tablename__ = "customs_jobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()

    enquiry_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("enquiries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    shipment_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True, index=True
    )
    client_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("clients.id", ondelete="SET NULL"), nullable=True, index=True
    )

    direction: Mapped[str] = mapped_column(String(16), nullable=False, default="import")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft", index=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="manual")

    partner_job_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    bill_of_entry_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    shipping_bill_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    icegate_ref: Mapped[str | None] = mapped_column(String(128), nullable=True)
    cha_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    iec_code: Mapped[str | None] = mapped_column(String(32), nullable=True)

    #: Immutable handoff snapshot (parties, HS, ports, weights, GSTIN, docs checklist).
    payload_snapshot: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    doc_checklist: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    status_history: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    handed_off_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class CustomsPartnerSettings(Base):
    """Per-tenant customs partner adapter config (no ICEGATE credentials)."""

    __tablename__ = "customs_partner_settings"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="manual")
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    handoff_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    portal_url_template: Mapped[str | None] = mapped_column(Text, nullable=True)
    webhook_secret_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
