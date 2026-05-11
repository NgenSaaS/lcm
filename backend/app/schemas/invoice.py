"""Strict invoice request schemas."""
from __future__ import annotations

from pydantic import Field, model_validator

from app.schemas.common import OptFloat, OptStr, StrictCamelModel


class InvoiceItemWrite(StrictCamelModel):
    id: OptStr = None
    name: str = Field(..., min_length=1, max_length=255)
    quantity: float = 1
    price: float = 0
    tax_percent: float = 0


class InvoiceWrite(StrictCamelModel):
    id: OptStr = None
    invoice_id: OptStr = None
    client_id: OptStr = None
    quote_id: OptStr = None
    billing_address: OptStr = None
    items: list[InvoiceItemWrite] = Field(default_factory=list)
    total_amount: OptFloat = None
    paid_amount: float = 0
    due_amount: float = 0
    payment_status: OptStr = None
    payment_method: OptStr = None
    currency: OptStr = None
    due_date: OptStr = None

    @model_validator(mode="after")
    def _check_required(self) -> "InvoiceWrite":
        if not (self.client_id or "").strip():
            raise ValueError("clientId is required")
        if not (self.billing_address or "").strip():
            raise ValueError("billingAddress is required")
        if not self.items or not (self.items[0].name or "").strip():
            raise ValueError("at least one item with name is required")
        return self
