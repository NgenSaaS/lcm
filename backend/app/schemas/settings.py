"""Brevo / UI settings request schemas (singleton rows)."""
from __future__ import annotations

from pydantic import Field

from app.schemas.common import OptStr, StrictCamelModel


class BrevoSettingsWrite(StrictCamelModel):
    api_key: OptStr = None
    sender_email: OptStr = None
    sender_name: OptStr = None
    reply_to_email: OptStr = None
    organization_name: OptStr = None


class UiSettingsWrite(StrictCamelModel):
    sidebar_collapsed: bool | None = None
    dashboard_show_kpis: bool | None = None
    app_tour_enabled: bool | None = None
    quick_enquiry_bot_enabled: bool | None = None
    bulk_import_sync_limit: int | None = None
    bulk_import_max_rows: int | None = None
    bulk_import_worker_batch_size: int | None = None
    strict_compliance_validation: bool | None = None


class CrmBrandingSettingsWrite(StrictCamelModel):
    """Preserve empty strings so the API can clear logo / header."""

    application_name: str | None = Field(default=None)
    application_logo_url: str | None = Field(default=None)
    favicon_url: str | None = Field(default=None)
    company_logo_url: str | None = Field(default=None)
    document_header: str | None = Field(default=None)


class AppearanceSettingsWrite(StrictCamelModel):
    theme_id: str | None = Field(default=None, alias="themeId")
    color_mode: str | None = Field(default=None, alias="colorMode")
    font_pair_id: str | None = Field(default=None, alias="fontPairId")
    density: str | None = None
    animation_speed: str | None = Field(default=None, alias="animationSpeed")
    primary_override: str | None = Field(default=None, alias="primaryOverride")
