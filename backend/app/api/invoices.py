from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import invoice as invoice_crud
from app.database import get_db
from app.deps import StaffUser
from app.schemas.invoice import InvoiceWrite
from app.services import pdf_documents

router = APIRouter()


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


@router.get("/{invoice_id}/documents/invoice")
def download_invoice_document(
    invoice_id: str,
    _user: StaffUser,
    db: Session = Depends(get_db),
    doc_format: Literal["pdf", "doc"] = Query("pdf", alias="format"),
    variant: str | None = Query(
        None,
        description="air_export, sea_export, air_import, sea_import — default from linked enquiry",
    ),
):
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if variant is not None and variant not in pdf_documents.INVOICE_FILES:
        raise HTTPException(
            status_code=422,
            detail="variant must be one of: air_export, sea_export, air_import, sea_import",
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
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    try:
        pdf_bytes = pdf_documents.build_bl_pdf_bytes(db, invoice_id)
    except FileNotFoundError as e:
        raise HTTPException(status_code=500, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not build BL PDF: {e!s}",
        ) from e
    if doc_format == "doc":
        try:
            body = pdf_documents.pdf_bytes_to_docx_bytes(pdf_bytes)
        except RuntimeError as e:
            raise HTTPException(status_code=501, detail=str(e)) from e
        name = f"bl-{inv.get('invoiceId') or invoice_id}.docx"
        return Response(
            content=body,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    name = f"bl-{inv.get('invoiceId') or invoice_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/{invoice_id}")
def get_invoice(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = invoice_crud.get_invoice(db, invoice_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_invoice(body: InvoiceWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return invoice_crud.create_invoice(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.put("/{invoice_id}")
def update_invoice(
    invoice_id: str, body: InvoiceWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    try:
        out = invoice_crud.replace_invoice(db, invoice_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return out


@router.delete("/{invoice_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_invoice(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    if not invoice_crud.delete_invoice(db, invoice_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return None
