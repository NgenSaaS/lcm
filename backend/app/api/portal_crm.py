"""Client portal — read-only enquiries, quotations, invoices, reports."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.crud import portal as portal_crud
from app.database import get_db
from app.deps import PortalUser, require_module
from app.services import pdf_documents

router = APIRouter(tags=["portal"], dependencies=[Depends(require_module("client_portal"))])


@router.get("/portal/enquiries")
def list_portal_enquiries(user: PortalUser, db: Session = Depends(get_db)):
    return portal_crud.list_enquiries_portal(db, user)


@router.get("/portal/enquiries/{enquiry_id}")
def get_portal_enquiry(enquiry_id: str, user: PortalUser, db: Session = Depends(get_db)):
    row = portal_crud.get_enquiry_portal(db, user, enquiry_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found")
    return row


@router.get("/portal/quotations")
def list_portal_quotations(user: PortalUser, db: Session = Depends(get_db)):
    return portal_crud.list_quotations_portal(db, user)


@router.get("/portal/quotations/{quotation_id}")
def get_portal_quotation(quotation_id: str, user: PortalUser, db: Session = Depends(get_db)):
    row = portal_crud.get_quotation_portal(db, user, quotation_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found")
    return row


@router.get("/portal/invoices")
def list_portal_invoices(user: PortalUser, db: Session = Depends(get_db)):
    return portal_crud.list_invoices_portal(db, user)


@router.get("/portal/invoices/{invoice_id}")
def get_portal_invoice(invoice_id: str, user: PortalUser, db: Session = Depends(get_db)):
    row = portal_crud.get_invoice_portal(db, user, invoice_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    return row


@router.post("/portal/invoices/{invoice_id}/payment-link")
def portal_invoice_payment_link(
    invoice_id: str, user: PortalUser, db: Session = Depends(get_db)
):
    """Client portal self-service pay — same Razorpay link flow as staff Collect payment."""
    row = portal_crud.get_invoice_portal(db, user, invoice_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    from app.models.invoice import Invoice
    from app.services import freight_payments as fp

    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    if (inv.payment_status_code or "") == "Paid":
        raise HTTPException(status_code=400, detail="Invoice is already paid")
    try:
        intent = fp.create_payment_link(db, invoice=inv, actor_user_id=user.id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return {
        "id": intent.id,
        "invoiceId": invoice_id,
        "paymentUrl": intent.payment_url,
        "amount": float(intent.amount),
        "currency": intent.currency,
        "status": intent.status,
    }


@router.get("/portal/invoices/{invoice_id}/documents/invoice")
def download_portal_invoice_document(
    invoice_id: str,
    user: PortalUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
    variant: str | None = Query(None),
):
    if not portal_crud.get_invoice_portal(db, user, invoice_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    if variant is not None and variant not in pdf_documents.INVOICE_FILES:
        raise HTTPException(
            status_code=422,
            detail="variant must be one of: "
            + ", ".join(sorted(pdf_documents.INVOICE_FILES.keys())),
        )
    try:
        pdf_bytes = pdf_documents.build_invoice_pdf_bytes(db, invoice_id, variant=variant)
    except (FileNotFoundError, ValueError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not build invoice PDF: {e!s}") from e
    inv = portal_crud.get_invoice_portal(db, user, invoice_id)
    name = f"invoice-{inv.get('invoiceId') or invoice_id}.pdf"
    if doc_format == "doc":
        try:
            body = pdf_documents.pdf_bytes_to_docx_bytes(pdf_bytes)
        except RuntimeError as e:
            raise HTTPException(status_code=501, detail=str(e)) from e
        name = name.replace(".pdf", ".docx")
        return Response(
            content=body,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/portal/invoices/{invoice_id}/documents/bl")
def download_portal_bl_document(
    invoice_id: str,
    user: PortalUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
):
    if not portal_crud.get_invoice_portal(db, user, invoice_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    try:
        pdf_bytes = pdf_documents.build_bl_pdf_bytes(db, invoice_id)  # kind from linked enquiry
    except (FileNotFoundError, ValueError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not build BL PDF: {e!s}") from e
    inv = portal_crud.get_invoice_portal(db, user, invoice_id)
    name = f"bl-{inv.get('invoiceId') or invoice_id}.pdf"
    if doc_format == "doc":
        try:
            body = pdf_documents.pdf_bytes_to_docx_bytes(pdf_bytes)
        except RuntimeError as e:
            raise HTTPException(status_code=501, detail=str(e)) from e
        name = name.replace(".pdf", ".docx")
        return Response(
            content=body,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/portal/reports/data")
def portal_reports_data(user: PortalUser, db: Session = Depends(get_db)):
    return portal_crud.portal_report_bundle(db, user)
