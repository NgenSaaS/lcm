"""Shared helpers for bulk-import tests."""
from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.runner import run_import_job
from app.models import Client, Enquiry, Invoice, Quotation, Shipment, UiSettings
from app.tenant_context import DEFAULT_TENANT_ID


def workbook_bytes(headers: list[str], rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws.append(headers)
    for row in rows:
        ws.append(row)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def workbook_bytes_wrong_sheet(headers: list[str], rows: list[list], sheet_name: str = "Sheet1") -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    ws.append(headers)
    for row in rows:
        ws.append(row)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def upload_import(
    client,
    auth_headers: dict[str, str],
    entity_type: str,
    headers: list[str],
    rows: list[list],
    *,
    filename: str = "upload.xlsx",
) -> Any:
    data = workbook_bytes(headers, rows)
    return client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": entity_type},
        files={
            "file": (
                filename,
                data,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )


def read_rejection_rows(xlsx_bytes: bytes) -> list[dict[str, Any]]:
    wb = load_workbook(BytesIO(xlsx_bytes), read_only=True, data_only=True)
    ws = wb["Rejections"]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()
    if len(rows) < 2:
        return []
    headers = [str(h) for h in rows[0]]
    out: list[dict[str, Any]] = []
    for row in rows[1:]:
        out.append({headers[i]: row[i] for i in range(len(headers)) if i < len(row)})
    return out


def seed_client(
    client,
    auth_headers: dict[str, str],
    *,
    client_name: str = "Seed Co",
    email: str = "seed-co@test.com",
    phone: str = "+1",
    company_name: str | None = None,
) -> dict[str, Any]:
    headers = ["clientName", "email", "phone"]
    row = [client_name, email, phone]
    if company_name is not None:
        headers.append("companyName")
        row.append(company_name)
    r = upload_import(client, auth_headers, "clients", headers, [row])
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 1
    return r.json()


def seed_enquiry(
    client,
    auth_headers: dict[str, str],
    db_session: Session,
    *,
    client_name: str = "Seed Co",
    enquiry_id: str | None = None,
) -> Enquiry:
    headers = ["clientName", "commodityDescription", "lineItemDescription"]
    row: list[Any] = [client_name, "Goods", "Line one"]
    if enquiry_id:
        headers.insert(1, "enquiryId")
        row.insert(1, enquiry_id)
    r = upload_import(client, auth_headers, "enquiries", headers, [row])
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 1
    if enquiry_id:
        enq = db_session.scalar(select(Enquiry).where(Enquiry.enquiry_id == enquiry_id))
    else:
        enq = db_session.scalar(
            select(Enquiry).order_by(Enquiry.created_at.desc()).limit(1)
        )
    assert enq is not None
    return enq


def seed_quotation(
    client,
    auth_headers: dict[str, str],
    db_session: Session,
    enquiry: Enquiry,
    *,
    client_name: str = "Seed Co",
    quote_id: str | None = None,
) -> Quotation:
    headers = ["clientName", "enquiryRef", "itemName", "itemQuantity", "itemPrice"]
    row: list[Any] = [client_name, enquiry.enquiry_id, "Freight", 1, 100]
    if quote_id:
        headers.insert(2, "quoteId")
        row.insert(2, quote_id)
    r = upload_import(client, auth_headers, "quotations", headers, [row])
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 1
    if quote_id:
        q = db_session.scalar(select(Quotation).where(Quotation.quote_id == quote_id))
    else:
        q = db_session.scalar(
            select(Quotation).where(Quotation.enquiry_id == enquiry.id)
        )
    assert q is not None
    return q


def seed_invoice(
    client,
    auth_headers: dict[str, str],
    db_session: Session,
    quote: Quotation,
    *,
    client_name: str = "Seed Co",
    invoice_id: str | None = None,
) -> Invoice:
    headers = [
        "clientName",
        "quoteRef",
        "billingAddress",
        "itemName",
        "itemQuantity",
        "itemPrice",
        "paymentStatus",
    ]
    row: list[Any] = [client_name, quote.quote_id, "1 Main St", "Line", 1, 100, "Pending"]
    if invoice_id:
        headers.insert(2, "invoiceId")
        row.insert(2, invoice_id)
    r = upload_import(client, auth_headers, "invoices", headers, [row])
    assert r.status_code == 201, r.text
    assert r.json()["successCount"] == 1
    if invoice_id:
        inv = db_session.scalar(select(Invoice).where(Invoice.invoice_id == invoice_id))
    else:
        inv = db_session.scalar(select(Invoice).where(Invoice.quote_id_text == quote.id))
    assert inv is not None
    return inv


def set_sync_limit(db_session: Session, limit: int) -> None:
    row = db_session.get(UiSettings, DEFAULT_TENANT_ID)
    if not row:
        row = UiSettings(tenant_id=DEFAULT_TENANT_ID)
        db_session.add(row)
    row.bulk_import_sync_limit = max(1, limit)
    db_session.commit()


def run_queued_job(db_session: Session, job_id: str) -> dict[str, Any]:
    return run_import_job(db_session, job_id)
