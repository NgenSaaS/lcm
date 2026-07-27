"""CSV GL export for invoices (Tally-friendly columns)."""
from __future__ import annotations

import csv
import io
from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.client import Client
from app.models.invoice import Invoice
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def export_invoices_gl_csv(
    db: Session,
    *,
    paid: Literal["all", "paid", "unpaid"] = "all",
    date_from: str | None = None,
    date_to: str | None = None,
) -> str:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    q = (
        select(Invoice, Client)
        .options(selectinload(Invoice.items))
        .outerjoin(Client, Client.id == Invoice.client_id)
        .where(Invoice.tenant_id == tid)
    )
    if paid == "paid":
        q = q.where(Invoice.payment_status_code == "Paid")
    elif paid == "unpaid":
        q = q.where(
            (Invoice.payment_status_code.is_(None))
            | (Invoice.payment_status_code != "Paid")
        )
    rows = db.execute(q.order_by(Invoice.created_at.asc())).all()

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(
        [
            "date",
            "invoice_id",
            "client",
            "debit",
            "credit",
            "tax",
            "currency",
            "payment_status",
            "paid_amount",
            "due_amount",
            "total_amount",
        ]
    )
    for inv, client in rows:
        created = inv.created_at
        if isinstance(created, datetime):
            d = created.date().isoformat()
        else:
            d = str(created or "")[:10]
        if date_from and d and d < date_from:
            continue
        if date_to and d and d > date_to:
            continue
        client_name = ""
        if client is not None:
            client_name = client.company_name or client.client_name or ""
        total = float(inv.total_amount or 0)
        # Simple AR posting: debit AR (total), credit revenue (total); tax column for info
        tax = 0.0
        for item in inv.items or []:
            tax += float(item.price or 0) * float(item.quantity or 0) * (
                float(item.tax_percent or 0) / 100.0
            )
        w.writerow(
            [
                d,
                inv.invoice_id or inv.id,
                client_name,
                f"{total:.2f}",
                f"{total:.2f}",
                f"{round(tax, 2):.2f}",
                inv.currency_code or "INR",
                inv.payment_status_code or "",
                f"{float(inv.paid_amount or 0):.2f}",
                f"{float(inv.due_amount or 0):.2f}",
                f"{total:.2f}",
            ]
        )
    return buf.getvalue()
