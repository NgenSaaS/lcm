# Frontend API payloads (strict backend)

Write endpoints use Pydantic models with `extra='forbid'`. Any property not defined on the model returns **422**.

## Enquiries

`buildEnquiryPayload()` in `src/pages/enquiries/enquiryShared.js` currently spreads `...form`, which can include UI-only or legacy keys. If saves start failing with 422, strip the payload to only the fields supported by the backend (`EnquiryWrite` in `backend/app/schemas/enquiry.py`), or remove the spread and build an explicit object.

## Clients / quotations / invoices

Align request bodies with `ClientWrite`, `QuotationWrite`, and `InvoiceWrite` in `backend/app/schemas/`.

## Email templates

Align with `EmailTemplateWrite` (`backend/app/schemas/email_template.py`). Legacy `body` is accepted as an alias for `bodyHtmlTemplate`.
