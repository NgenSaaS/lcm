from pydantic import EmailStr, Field

from app.schemas.common import StrictCamelModel


class BrevoRecipientWrite(StrictCamelModel):
    email: EmailStr


class InvoiceBrevoShareWrite(StrictCamelModel):
    to: list[BrevoRecipientWrite] = Field(..., min_length=1)
    subject: str = Field(..., min_length=1, max_length=998)
    html_content: str = Field(..., min_length=1)
    attach_invoice_pdf: bool = True
    attach_bl_pdf: bool = True
