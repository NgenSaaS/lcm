"""Brevo / UI settings request schemas (singleton rows)."""
from __future__ import annotations

from typing import Any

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


class DocumentNumberingSettingsWrite(StrictCamelModel):
    """Settings → Document numbering (prefix, digits, date segment, sequence counters)."""

    code_conventions: dict[str, Any] | None = Field(default=None, alias="codeConventions")
    code_counters: dict[str, Any] | None = Field(default=None, alias="codeCounters")


class CrmBrandingSettingsWrite(StrictCamelModel):
    """Preserve empty strings so the API can clear logo / header."""

    application_name: str | None = Field(default=None)
    application_logo_url: str | None = Field(default=None)
    favicon_url: str | None = Field(default=None)
    company_logo_url: str | None = Field(default=None)
    document_header: str | None = Field(default=None)
