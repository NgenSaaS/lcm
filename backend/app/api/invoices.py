from __future__ import annotations

import base64
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import invoice as invoice_crud
from app.crud import settings as settings_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.schemas.brevo_share import InvoiceBrevoShareWrite
from app.schemas.invoice import InvoiceWrite
from app.services import pdf_documents
from app.services.audit import record_audit
from app.services.brevo_send import brevo_sender_from_settings, send_brevo_payload
from app.services.entitlements import assert_tenant_writable
from app.services.gl_export import export_invoices_gl_csv

log = logging.getLogger(__name__)

router = APIRouter(dependencies=[Depends(require_module("invoices"))])


@router.get("")
def list_invoices(
    _user: StaffUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: invoice_crud.list_invoices_page(db, limit=limit, offset=offset, cursor=cursor)
    )


@router.get("/export/gl.csv")
def export_gl_csv(
    _user: StaffUser,
    db: Session = Depends(get_db),
    paid: Literal["all", "paid", "unpaid"] = Query("all"),
    date_from: str | None = Query(None, alias="dateFrom"),
    date_to: str | None = Query(None, alias="dateTo"),
):
    """Tally-friendly GL CSV export for invoices (Milestone A)."""
    csv_text = export_invoices_gl_csv(db, paid=paid, date_from=date_from, date_to=date_to)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="invoices-gl.csv"'},
    )


@router.get("/{invoice_id}/documents/invoice")
def download_invoice_document(
    invoice_id: str,
    _user: StaffUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
    variant: str | None = Query(
        None,
        description="air|sea|road|multimodal × import|export — default from linked enquiry",
    ),
):
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if variant is not None and variant not in pdf_documents.INVOICE_FILES:
        raise HTTPException(
            status_code=422,
            detail="variant must be one of: "
            + ", ".join(sorted(pdf_documents.INVOICE_FILES.keys())),
        )
    try:
        pdf_bytes = pdf_documents.build_invoice_pdf_bytes(db, invoice_id, variant=variant)
    except FileNotFoundError as e:
        raise HTTPException(status_code=500, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not build invoice PDF: {e!s}",
        ) from e
    if doc_format == "doc":
        try:
            body = pdf_documents.pdf_bytes_to_docx_bytes(pdf_bytes)
        except RuntimeError as e:
            raise HTTPException(status_code=501, detail=str(e)) from e
        name = f"invoice-{inv.get('invoiceId') or invoice_id}.docx"
        return Response(
            content=body,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    name = f"invoice-{inv.get('invoiceId') or invoice_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/{invoice_id}/documents/bl")
def download_bl_document(
    invoice_id: str,
    _user: StaffUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
):
    return _download_transport_doc(invoice_id, db, doc_format=doc_format, kind="bl")


@router.get("/{invoice_id}/documents/awb")
def download_awb_document(
    invoice_id: str,
    _user: StaffUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
):
    return _download_transport_doc(invoice_id, db, doc_format=doc_format, kind="awb")


@router.get("/{invoice_id}/documents/cmr")
def download_cmr_document(
    invoice_id: str,
    _user: StaffUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
):
    return _download_transport_doc(invoice_id, db, doc_format=doc_format, kind="cmr")


def _download_transport_doc(
    invoice_id: str,
    db: Session,
    *,
    doc_format: Literal["pdf", "doc"],
    kind: str,
):
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    try:
        pdf_bytes = pdf_documents.build_bl_pdf_bytes(db, invoice_id, kind=kind)
    except FileNotFoundError as e:
        raise HTTPException(status_code=500, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not build {kind.upper()} PDF: {e!s}",
        ) from e
    prefix = pdf_documents.transport_doc_filename_prefix(kind)
    if doc_format == "doc":
        try:
            body = pdf_documents.pdf_bytes_to_docx_bytes(pdf_bytes)
        except RuntimeError as e:
            raise HTTPException(status_code=501, detail=str(e)) from e
        name = f"{prefix}-{inv.get('invoiceId') or invoice_id}.docx"
        return Response(
            content=body,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    name = f"{prefix}-{inv.get('invoiceId') or invoice_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


def _invoice_brevo_attachments(
    db: Session,
    invoice_id: str,
    inv: dict,
    *,
    attach_invoice_pdf: bool,
    attach_bl_pdf: bool,
) -> list[dict[str, str]]:
    """Build Brevo attachment payloads (base64 PDF content) without sending through the browser."""
    attachments: list[dict[str, str]] = []
    label = str(inv.get("invoiceId") or invoice_id)
    invoice_attached = False
    bl_attached = False

    if attach_invoice_pdf:
        try:
            pdf_bytes = pdf_documents.build_invoice_pdf_bytes(db, invoice_id)
        except FileNotFoundError as e:
            raise HTTPException(status_code=500, detail=str(e)) from e
        except ValueError as e:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
        except Exception as e:
            raise HTTPException(
                status_code=500,
                detail=f"Could not build invoice PDF: {e!s}",
            ) from e
        attachments.append(
            {
                "name": f"invoice-{label}.pdf",
                "content": base64.b64encode(pdf_bytes).decode("ascii"),
            }
        )
        invoice_attached = True

    if attach_bl_pdf:
        try:
            pdf_bytes = pdf_documents.build_bl_pdf_bytes(db, invoice_id)
            attachments.append(
                {
                    "name": f"bl-{label}.pdf",
                    "content": base64.b64encode(pdf_bytes).decode("ascii"),
                }
            )
            bl_attached = True
        except Exception as e:
            if attach_invoice_pdf and invoice_attached:
                log.warning("BL PDF unavailable for invoice %s: %s", invoice_id, e)
            else:
                raise HTTPException(
                    status_code=500,
                    detail=f"Could not build bill of lading PDF: {e!s}",
                ) from e

    if attach_invoice_pdf and not invoice_attached:
        raise HTTPException(status_code=500, detail="Could not generate invoice PDF for email attachment.")
    if attach_bl_pdf and not bl_attached and not attach_invoice_pdf:
        raise HTTPException(status_code=500, detail="Could not generate bill of lading PDF for email attachment.")

    return attachments


@router.post("/{invoice_id}/share/brevo")
async def share_invoice_brevo(
    invoice_id: str,
    body: InvoiceBrevoShareWrite,
    _user: StaffUser,
    db: Session = Depends(get_db),
):
    """Send invoice email via Brevo with PDFs generated on the server (avoids large browser uploads)."""
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)

    brevo = settings_crud.get_brevo_settings(db)
    sender = brevo_sender_from_settings(brevo)

    attachments: list[dict[str, str]] = []
    if body.attach_invoice_pdf or body.attach_bl_pdf:
        attachments = _invoice_brevo_attachments(
            db,
            invoice_id,
            inv,
            attach_invoice_pdf=body.attach_invoice_pdf,
            attach_bl_pdf=body.attach_bl_pdf,
        )

    payload: dict = {
        "sender": sender,
        "to": [{"email": str(r.email)} for r in body.to],
        "subject": body.subject,
        "htmlContent": body.html_content,
    }
    if attachments:
        payload["attachment"] = attachments
    reply_to = str(brevo.get("replyToEmail") or "").strip()
    if reply_to:
        payload["replyTo"] = {"email": reply_to}

    return await send_brevo_payload(db, payload)


@router.get("/{invoice_id}")
def get_invoice(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = invoice_crud.get_invoice(db, invoice_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_invoice(body: InvoiceWrite, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    try:
        out = invoice_crud.create_invoice(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    record_audit(
        db,
        action="invoice.create",
        actor_user_id=_user.id,
        resource_type="invoice",
        resource_id=str(out.get("id") or ""),
        commit=True,
    )
    return out


@router.put("/{invoice_id}")
def update_invoice(
    invoice_id: str, body: InvoiceWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    assert_tenant_writable(db)
    try:
        out = invoice_crud.replace_invoice(db, invoice_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="invoice.update",
        actor_user_id=_user.id,
        resource_type="invoice",
        resource_id=invoice_id,
        commit=True,
    )
    return out


@router.delete("/{invoice_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_invoice(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    if not invoice_crud.delete_invoice(db, invoice_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="invoice.delete",
        actor_user_id=_user.id,
        resource_type="invoice",
        resource_id=invoice_id,
        commit=True,
    )
    return None
