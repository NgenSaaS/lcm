"""Per-tenant settings tables (one row per tenant)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class BrevoSettings(Base):
    __tablename__ = "brevo_settings"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    sender_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    sender_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply_to_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    organization_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class UiSettings(Base):
    __tablename__ = "ui_settings"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    sidebar_collapsed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    dashboard_show_kpis: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    app_tour_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    quick_enquiry_bot_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    bulk_import_sync_limit: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    bulk_import_max_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=10000)
    bulk_import_worker_batch_size: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    strict_compliance_validation: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class CrmBrandingSettings(Base):
    """App shell branding + logo/header for freight invoice / BL PDF templates."""

    __tablename__ = "crm_branding_settings"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    application_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    application_logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    favicon_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    company_logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    document_header: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class DemoSeedMarker(Base):
    """Tracks demo/sample data version per tenant."""

    __tablename__ = "demo_seed_marker"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    sample_data_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class AppearanceSettings(Base):
    """Tenant-synced Theme Manager appearance (web + mobile Boss console)."""

    __tablename__ = "appearance_settings"

    tenant_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True
    )
    theme_id: Mapped[str] = mapped_column(String(64), nullable=False, default="freightDesk")
    color_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="light")
    font_pair_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    density: Mapped[str] = mapped_column(String(32), nullable=False, default="comfortable")
    animation_speed: Mapped[str] = mapped_column(String(16), nullable=False, default="normal")
    primary_override: Mapped[str | None] = mapped_column(String(32), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
