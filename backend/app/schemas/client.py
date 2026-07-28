"""Strict client request schemas."""
from __future__ import annotations

import re

from pydantic import EmailStr, Field, field_validator

from app.schemas.common import OptStr, StrictCamelModel

_EMAIL_RX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class ClientWrite(StrictCamelModel):
    """Schema for both create and replace operations on a ``Client`` row."""

    id: OptStr = None
    client_name: str = Field(..., min_length=1, max_length=255)
    company_name: OptStr = None
    logo_url: OptStr = None
    logo_alt: OptStr = None
    email: EmailStr
    phone: str = Field(..., min_length=1, max_length=64)
    alternate_phone: OptStr = None
    address: OptStr = None
    city: OptStr = None
    state: OptStr = None
    country: OptStr = None
    gst_tax_id: OptStr = None
    iec_code: OptStr = None
    industry: OptStr = None
    contact_person_name: OptStr = None
    contact_person_role: OptStr = None
    contact_person_email: OptStr = None
    notes: OptStr = None
    status: str = Field(default="Active")

    @field_validator("status")
    @classmethod
    def _check_status(cls, v: str) -> str:
        if v not in ("Active", "Inactive"):
            raise ValueError("status must be 'Active' or 'Inactive'")
        return v

    @field_validator("contact_person_email")
    @classmethod
    def _check_contact_email(cls, v: str | None) -> str | None:
        if v and not _EMAIL_RX.match(v):
            raise ValueError("contactPersonEmail is not a valid email address")
        return v
