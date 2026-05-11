"""Strict quotation request schemas."""
from __future__ import annotations

from pydantic import Field, model_validator

from app.schemas.common import OptDateTime, OptFloat, OptStr, StrictCamelModel


class QuotationItemWrite(StrictCamelModel):
    id: OptStr = None
    name: str = Field(..., min_length=1, max_length=255)
    quantity: float = 1
    price: float = 0
    tax_percent: float = 0


class QuotationWrite(StrictCamelModel):
    id: OptStr = None
    quote_id: OptStr = None
    client_id: OptStr = None
    enquiry_id: OptStr = None
    status: OptStr = None
    currency: OptStr = None
    discount: float = 0
    subtotal: OptFloat = None
    tax_total: OptFloat = None
    total: OptFloat = None
    final_amount: OptFloat = None
    client_response_token: OptStr = None
    client_responded_at: OptDateTime = None
    client_response_action: OptStr = None
    items: list[QuotationItemWrite] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_required(self) -> "QuotationWrite":
        if not (self.client_id or "").strip():
            raise ValueError("clientId is required")
        if not self.items or not (self.items[0].name or "").strip():
            raise ValueError("at least one item with name is required")
        return self
