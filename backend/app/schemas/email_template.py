"""Strict email-template request schemas."""
from __future__ import annotations

from pydantic import Field, model_validator

from app.schemas.common import OptInt, OptStr, StrictCamelModel


class BrandingWrite(StrictCamelModel):
    company_name: OptStr = None
    accent_color: OptStr = None
    logo_url: OptStr = None
    logo_alt: OptStr = None
    logo_max_width_px: OptInt = None
    header_tagline: OptStr = None
    footer_note: OptStr = None


class EmailTemplateWrite(StrictCamelModel):
    id: OptStr = None
    name: str = Field(default="", max_length=255)
    category: OptStr = None
    subject_template: OptStr = None
    body_html_template: OptStr = None
    is_default: bool = False
    branding: BrandingWrite | None = None
    # Legacy test / client alias: ``body`` maps to ``bodyHtmlTemplate``
    body: OptStr = None

    @model_validator(mode="after")
    def _map_body(self) -> "EmailTemplateWrite":
        if self.body and not self.body_html_template:
            object.__setattr__(self, "body_html_template", self.body)
        return self
