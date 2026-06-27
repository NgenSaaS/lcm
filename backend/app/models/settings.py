"""Singleton-row settings tables (one row per namespace, ``id`` always ``1``)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class BrevoSettings(Base):
    __tablename__ = "brevo_settings"
    __table_args__ = (CheckConstraint("id = 1", name="brevo_settings_singleton_chk"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, server_default="1")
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
    __table_args__ = (CheckConstraint("id = 1", name="ui_settings_singleton_chk"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, server_default="1")
    sidebar_collapsed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    dashboard_show_kpis: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    app_tour_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    quick_enquiry_bot_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    bulk_import_sync_limit: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    bulk_import_max_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=10000)
    bulk_import_worker_batch_size: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class CrmBrandingSettings(Base):
    """App shell branding + logo/header for freight invoice / BL PDF templates."""

    __tablename__ = "crm_branding_settings"
    __table_args__ = (CheckConstraint("id = 1", name="crm_branding_settings_singleton_chk"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, server_default="1")
    application_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    application_logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    favicon_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    company_logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    document_header: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class DemoSeedMarker(Base):
    """Replaces the legacy ``app_settings('seed')`` row used by demo data tooling."""

    __tablename__ = "demo_seed_marker"
    __table_args__ = (CheckConstraint("id = 1", name="demo_seed_marker_singleton_chk"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, server_default="1")
    sample_data_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
