"""Normalized ``email_templates`` table — branding fields are flattened columns."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import TenantIdColumn


class EmailTemplate(Base):
    __tablename__ = "email_templates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    name: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    category_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_email_template_category.code", ondelete="RESTRICT"), nullable=True
    )
    subject_template: Mapped[str | None] = mapped_column(Text, nullable=True)
    body_html_template: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    branding_company_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    branding_accent_color: Mapped[str | None] = mapped_column(Text, nullable=True)
    branding_logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    branding_logo_alt: Mapped[str | None] = mapped_column(Text, nullable=True)
    branding_logo_max_width_px: Mapped[int | None] = mapped_column(Integer, nullable=True)
    branding_header_tagline: Mapped[str | None] = mapped_column(Text, nullable=True)
    branding_footer_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
