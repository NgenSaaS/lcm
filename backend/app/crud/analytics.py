"""SQL aggregates for dashboard/reports — avoids loading full tables into the API process."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.crud import shipment as shipment_crud
from app.crud.list_query import cached_count, tenant_list_keys
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def dashboard_summary(db: Session, *, assigned_sales_user_id: str | None = None) -> dict[str, Any]:
    """KPIs and chart series for the staff dashboard."""
    tid = _tid()
    enq_filter = " AND tenant_id = :tid"
    params: dict[str, Any] = {"tid": tid}
    if assigned_sales_user_id:
        enq_filter += " AND assigned_sales_user_id = :sales_uid"
        params["sales_uid"] = assigned_sales_user_id

    status_rows = db.execute(
        text(
            f"""
            SELECT status_code AS status, COUNT(*)::int AS n
            FROM enquiries
            WHERE 1=1 {enq_filter}
            GROUP BY status_code
            """
        ),
        params,
    ).mappings()
    enquiry_by_status = {str(r["status"]): int(r["n"]) for r in status_rows}

    revenue_row = db.execute(
        text(
            """
            SELECT COALESCE(SUM(paid_amount), 0)::float AS revenue
            FROM invoices
            WHERE payment_status_code = 'Paid' AND tenant_id = :tid
            """
        ),
        {"tid": tid},
    ).mappings().first()
    revenue = float(revenue_row["revenue"] if revenue_row else 0)

    trend_rows = db.execute(
        text(
            """
            SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'Mon') AS label,
                   to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS key,
                   COALESCE(SUM(paid_amount), 0)::float AS revenue
            FROM invoices
            WHERE payment_status_code = 'Paid'
              AND tenant_id = :tid
              AND created_at >= (date_trunc('month', NOW() AT TIME ZONE 'UTC') - INTERVAL '5 months')
            GROUP BY 1, 2
            ORDER BY 2
            """
        ),
        {"tid": tid},
    ).mappings()
    revenue_trend = [
        {"name": str(r["label"]), "revenue": float(r["revenue"] or 0)} for r in trend_rows
    ]

    return {
        "counts": {
            "clients": cached_count(db, tenant_list_keys("clients")[0], client_crud.count_clients),
            "enquiries": cached_count(
                db, tenant_list_keys("enquiries")[0], enquiry_crud.count_enquiries
            ),
            "quotations": cached_count(
                db, tenant_list_keys("quotations")[0], quotation_crud.count_quotations
            ),
            "invoices": cached_count(
                db, tenant_list_keys("invoices")[0], invoice_crud.count_invoices
            ),
            "shipments": cached_count(
                db, tenant_list_keys("shipments")[0], shipment_crud.count_shipments
            ),
        },
        "enquiryByStatus": enquiry_by_status,
        "revenuePaid": revenue,
        "revenueTrend": revenue_trend,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }
