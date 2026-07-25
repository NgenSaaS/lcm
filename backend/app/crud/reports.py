"""Server-side reporting from materialized views + SQL aggregates."""
from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.redis_cache import cache_get, cache_set

_SALES_ROLES = ("sales", "admin", "boss")


def _parse_range(
    preset: str | None,
    from_iso: str | None,
    to_iso: str | None,
) -> tuple[datetime | None, datetime | None, str]:
    now = datetime.now(timezone.utc)
    if from_iso or to_iso:
        start = datetime.fromisoformat(from_iso.replace("Z", "+00:00")) if from_iso else None
        end = datetime.fromisoformat(to_iso.replace("Z", "+00:00")) if to_iso else None
        return start, end, "custom"
    preset = preset or "ytd"
    if preset == "all":
        return None, None, preset
    if preset == "this_month":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return start, now, preset
    if preset == "last_month":
        first_this = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        end = first_this
        if first_this.month == 1:
            start = first_this.replace(year=first_this.year - 1, month=12)
        else:
            start = first_this.replace(month=first_this.month - 1)
        return start, end, preset
    if preset == "ytd":
        start = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        return start, now, preset
    if preset == "last_12":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        for _ in range(11):
            if start.month == 1:
                start = start.replace(year=start.year - 1, month=12)
            else:
                start = start.replace(month=start.month - 1)
        return start, now, preset
    start = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    return start, now, "ytd"


def _range_clause(alias: str, params: dict[str, Any], start: datetime | None, end: datetime | None) -> str:
    parts = []
    if start is not None:
        params["range_start"] = start
        parts.append(f"{alias}.created_at >= :range_start")
    if end is not None:
        params["range_end"] = end
        parts.append(f"{alias}.created_at <= :range_end")
    return (" AND " + " AND ".join(parts)) if parts else ""


def _cache_key(preset: str, from_iso: str | None, to_iso: str | None, sales_uid: str | None) -> str:
    from app.tenant_context import tenant_cache_prefix

    raw = json.dumps(
        {"p": preset, "f": from_iso, "t": to_iso, "s": sales_uid},
        sort_keys=True,
        separators=(",", ":"),
    )
    h = hashlib.sha256(raw.encode()).hexdigest()[:16]
    return f"{tenant_cache_prefix()}reports:{h}"


def _rows(db: Session, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    return [dict(r) for r in db.execute(text(sql), params).mappings()]


def _normalize_kpis(row: dict[str, Any]) -> dict[str, Any]:
    """Ensure camelCase KPI keys for the frontend (handles legacy snake_case / cache)."""

    def _num(*keys: str, default: float = 0) -> float:
        for key in keys:
            if key in row and row[key] is not None:
                return float(row[key])
        return default

    enquiries = int(_num("enquiries"))
    quoted_enquiries = int(row.get("quotedEnquiries") or row.get("quoted_enquiries") or 0)
    conversion = row.get("conversionRate")
    if conversion is None:
        conversion = round((quoted_enquiries / enquiries) * 1000, 1) / 10 if enquiries else 0

    return {
        "newClients": int(_num("newClients", "new_clients")),
        "enquiries": enquiries,
        "quotations": int(_num("quotations")),
        "invoices": int(_num("invoices")),
        "pipelineValue": _num("pipelineValue", "pipeline_value"),
        "quotedValue": _num("quotedValue", "quoted_value"),
        "wonQuoteValue": _num("wonQuoteValue", "won_quote_value"),
        "billed": _num("billed"),
        "collected": _num("collected"),
        "outstanding": _num("outstanding"),
        "quotedEnquiries": quoted_enquiries,
        "conversionRate": float(conversion),
    }


def _invoice_sales_filter(enq_sub: str, q_rng: str, q_sales: str) -> str:
    """Restrict invoices to a sales rep's enquiry → quote chain (PK or human quote id)."""
    if not q_sales:
        return ""
    return f""" AND (
        i.quote_id IN (SELECT q.id::text FROM mv_rpt_quotations q WHERE 1=1 {q_rng} {q_sales})
        OR i.quote_id IN (
            SELECT qt.quote_id FROM quotations qt
            WHERE qt.quote_id IS NOT NULL
              AND qt.enquiry_id IN ({enq_sub})
        )
    )"""


def _scalar(db: Session, sql: str, params: dict[str, Any]) -> Any:
    return db.execute(text(sql), params).scalar()


def build_reports_bundle(
    db: Session,
    *,
    preset: str | None = "ytd",
    from_iso: str | None = None,
    to_iso: str | None = None,
    sales_user_id: str | None = None,
) -> dict[str, Any]:
    start, end, resolved_preset = _parse_range(preset, from_iso, to_iso)
    ck = _cache_key(resolved_preset, from_iso, to_iso, sales_user_id)
    hit = cache_get(ck)
    if hit is not None:
        return hit

    params: dict[str, Any] = {}
    e_rng = _range_clause("e", params, start, end)
    q_rng = _range_clause("q", params, start, end)
    i_rng = _range_clause("i", params, start, end)

    sales_clause_e = ""
    if sales_user_id:
        params["sales_uid"] = sales_user_id
        sales_clause_e = " AND e.assigned_sales_user_id = :sales_uid"
        new_clients_sql = f"""
            (SELECT COUNT(DISTINCT e.client_id)::int FROM mv_rpt_enquiries e
                WHERE e.client_id IS NOT NULL {e_rng} {sales_clause_e})
        """
    else:
        new_clients_sql = f"(SELECT COUNT(*)::int FROM mv_rpt_clients c WHERE 1=1 {_range_clause('c', params, start, end)})"

    # Scoped enquiry ids for sales filter (quotations/invoices chain)
    enq_sub = f"""
        SELECT e.id FROM mv_rpt_enquiries e
        WHERE 1=1 {e_rng} {sales_clause_e}
    """

    q_sales = ""
    i_sales = ""
    if sales_user_id:
        q_sales = f" AND q.enquiry_id IN ({enq_sub})"
        i_sales = _invoice_sales_filter(enq_sub, q_rng, q_sales)

    kpis_sql = f"""
        SELECT
            {new_clients_sql} AS "newClients",
            (SELECT COUNT(*)::int FROM mv_rpt_enquiries e WHERE 1=1 {e_rng} {sales_clause_e}) AS enquiries,
            (SELECT COUNT(*)::int FROM mv_rpt_quotations q WHERE 1=1 {q_rng} {q_sales}) AS quotations,
            (SELECT COUNT(*)::int FROM mv_rpt_invoices i WHERE 1=1 {i_rng} {i_sales}) AS invoices,
            (SELECT COALESCE(SUM(e.target_budget), 0)::float FROM mv_rpt_enquiries e
                WHERE e.status_code IS DISTINCT FROM 'Closed' {e_rng} {sales_clause_e}) AS "pipelineValue",
            (SELECT COALESCE(SUM(q.final_amount), 0)::float FROM mv_rpt_quotations q
                WHERE q.status_code NOT IN ('Draft', 'Rejected') {q_rng} {q_sales}) AS "quotedValue",
            (SELECT COALESCE(SUM(q.final_amount), 0)::float FROM mv_rpt_quotations q
                WHERE q.status_code = 'Accepted' {q_rng} {q_sales}) AS "wonQuoteValue",
            (SELECT COALESCE(SUM(i.total_amount), 0)::float FROM mv_rpt_invoices i WHERE 1=1 {i_rng} {i_sales}) AS billed,
            (SELECT COALESCE(SUM(i.paid_amount), 0)::float FROM mv_rpt_invoices i
                WHERE i.payment_status_code = 'Paid' {i_rng} {i_sales}) AS collected,
            (SELECT COALESCE(SUM(COALESCE(i.due_amount, GREATEST(i.total_amount - i.paid_amount, 0))), 0)::float
                FROM mv_rpt_invoices i WHERE i.payment_status_code IS DISTINCT FROM 'Paid' {i_sales}) AS outstanding
    """
    k = _normalize_kpis(dict(_rows(db, kpis_sql, params)[0]))

    quoted_enq_sql = f"""
        SELECT COUNT(DISTINCT q.enquiry_id)::int AS n
        FROM mv_rpt_quotations q WHERE q.enquiry_id IS NOT NULL {q_rng} {q_sales}
    """
    quoted_enquiries = int(_scalar(db, quoted_enq_sql, params) or 0)
    enq_count = int(k.get("enquiries") or 0)
    k["quotedEnquiries"] = quoted_enquiries
    k["conversionRate"] = round((quoted_enquiries / enq_count) * 1000, 1) / 10 if enq_count else 0

    _enq_fields = {
        "serviceType": "service_type_code",
        "enquiryTemplate": "enquiry_template",
        "status": "status_code",
        "shipmentType": "shipment_type_code",
        "salesChannel": "sales_channel",
        "customerType": "customer_type_code",
        "originCountry": "origin_country_code",
        "destCountry": "dest_country_code",
    }

    def group_enq(api_field: str) -> list[dict[str, Any]]:
        col = _enq_fields.get(api_field, api_field)
        sql = f"""
            SELECT COALESCE(NULLIF(TRIM(e.{col}::text), ''), '—') AS name, COUNT(*)::int AS count
            FROM mv_rpt_enquiries e WHERE 1=1 {e_rng} {sales_clause_e}
            GROUP BY 1 ORDER BY count DESC
        """
        return _rows(db, sql, params)

    quote_status = _rows(
        db,
        f"""
        SELECT q.status_code AS name, COUNT(*)::int AS count,
               COALESCE(SUM(q.final_amount), 0)::float AS value
        FROM mv_rpt_quotations q WHERE 1=1 {q_rng} {q_sales}
        GROUP BY q.status_code ORDER BY count DESC
        """,
        params,
    )

    inv_pay = _rows(
        db,
        f"""
        SELECT i.payment_status_code AS name, COUNT(*)::int AS count,
               COALESCE(SUM(i.total_amount), 0)::float AS amount
        FROM mv_rpt_invoices i WHERE 1=1 {i_rng} {i_sales}
        GROUP BY i.payment_status_code ORDER BY count DESC
        """,
        params,
    )

    trend = _rows(
        db,
        f"""
        SELECT to_char(mo.m, 'Mon') AS name,
               to_char(mo.m, 'YYYY-MM') AS key,
               COALESCE(e.c, 0)::int AS enquiries,
               COALESCE(q.c, 0)::int AS quotations,
               COALESCE(r.revenue, 0)::float AS revenue
        FROM generate_series(
            date_trunc('month', COALESCE(:range_start, NOW() - INTERVAL '5 months')),
            date_trunc('month', COALESCE(:range_end, NOW())),
            '1 month'::interval
        ) AS mo(m)
        LEFT JOIN (
            SELECT date_trunc('month', created_at) AS m, COUNT(*) AS c
            FROM mv_rpt_enquiries e WHERE 1=1 {e_rng} {sales_clause_e}
            GROUP BY 1
        ) e ON e.m = mo.m
        LEFT JOIN (
            SELECT date_trunc('month', created_at) AS m, COUNT(*) AS c
            FROM mv_rpt_quotations q WHERE 1=1 {q_rng} {q_sales}
            GROUP BY 1
        ) q ON q.m = mo.m
        LEFT JOIN (
            SELECT date_trunc('month', created_at) AS m, SUM(paid_amount) AS revenue
            FROM mv_rpt_invoices i WHERE payment_status_code = 'Paid' {i_rng} {i_sales}
            GROUP BY 1
        ) r ON r.m = mo.m
        ORDER BY mo.m
        LIMIT 14
        """,
        params,
    )

    top_clients = _rows(
        db,
        f"""
        SELECT i.client_id AS "clientId",
               COALESCE(c.company_name, c.client_name, i.client_id) AS name,
               SUM(i.paid_amount)::float AS revenue
        FROM mv_rpt_invoices i
        LEFT JOIN mv_rpt_clients c ON c.id = i.client_id
        WHERE i.payment_status_code = 'Paid' {i_rng} {i_sales}
        GROUP BY i.client_id, c.company_name, c.client_name
        ORDER BY revenue DESC NULLS LAST
        LIMIT 15
        """,
        params,
    )

    overdue = _rows(
        db,
        f"""
        SELECT
            COUNT(*) FILTER (WHERE due_date::date < CURRENT_DATE)::int AS "overdueCount",
            COALESCE(SUM(COALESCE(due_amount, GREATEST(total_amount - paid_amount, 0)))
                FILTER (WHERE due_date::date < CURRENT_DATE), 0)::float AS "overdueAmount",
            COUNT(*)::int AS "openCount"
        FROM mv_rpt_invoices i
        WHERE payment_status_code IS DISTINCT FROM 'Paid' {i_sales}
        """,
        params,
    )
    overdue_obj = overdue[0] if overdue else {"overdueCount": 0, "overdueAmount": 0, "openCount": 0}

    aging = [
        {"name": "Current (not due)", "amount": 0, "count": 0},
        {"name": "1–30 days past due", "amount": 0, "count": 0},
        {"name": "31–60 days past due", "amount": 0, "count": 0},
        {"name": "61–90 days past due", "amount": 0, "count": 0},
        {"name": "90+ days past due", "amount": 0, "count": 0},
    ]
    aging_rows = _rows(
        db,
        f"""
        SELECT
          CASE
            WHEN due_date IS NULL OR due_date::date >= CURRENT_DATE THEN 0
            WHEN CURRENT_DATE - due_date::date <= 30 THEN 1
            WHEN CURRENT_DATE - due_date::date <= 60 THEN 2
            WHEN CURRENT_DATE - due_date::date <= 90 THEN 3
            ELSE 4
          END AS bucket,
          COUNT(*)::int AS count,
          COALESCE(SUM(COALESCE(due_amount, GREATEST(total_amount - paid_amount, 0))), 0)::float AS amount
        FROM mv_rpt_invoices i
        WHERE payment_status_code IS DISTINCT FROM 'Paid' {i_sales}
        GROUP BY 1
        """,
        params,
    )
    for row in aging_rows:
        b = int(row["bucket"])
        if 0 <= b < len(aging):
            aging[b]["count"] = int(row["count"])
            aging[b]["amount"] = float(row["amount"] or 0)

    funnel_row = _rows(
        db,
        f"""
        WITH enq AS (
            SELECT id FROM mv_rpt_enquiries e WHERE 1=1 {e_rng} {sales_clause_e}
        ),
        qs AS (
            SELECT q.* FROM mv_rpt_quotations q
            WHERE 1=1 {q_rng}
              AND (q.enquiry_id IS NULL OR q.enquiry_id IN (SELECT id FROM enq))
              {q_sales}
        ),
        inv AS (
            SELECT i.* FROM mv_rpt_invoices i
            WHERE 1=1 {i_rng} {i_sales}
        )
        SELECT
            (SELECT COUNT(*)::int FROM enq) AS enquiries,
            (SELECT COUNT(DISTINCT enquiry_id)::int FROM qs WHERE enquiry_id IS NOT NULL) AS "enquiriesWithQuote",
            (SELECT COUNT(*)::int FROM qs) AS quotations,
            (SELECT COUNT(*)::int FROM qs WHERE status_code = 'Accepted') AS "quotationsAccepted",
            (SELECT COUNT(*)::int FROM qs WHERE status_code = 'Rejected') AS "quotationsRejected",
            (SELECT COUNT(*)::int FROM inv) AS invoices
        """,
        params,
    )
    funnel = funnel_row[0] if funnel_row else {}

    quote_outcomes = _rows(
        db,
        f"""
        SELECT status_code AS name, COUNT(*)::int AS count, COALESCE(SUM(final_amount), 0)::float AS value
        FROM mv_rpt_quotations q WHERE 1=1 {q_rng} {q_sales}
        GROUP BY status_code
        """,
        params,
    )

    sales_leaderboard = _rows(
        db,
        f"""
        SELECT u.id AS "userId", u.name, u.email, u.role,
            (SELECT COUNT(*)::int FROM mv_rpt_enquiries e
                WHERE e.assigned_sales_user_id = u.id {e_rng}) AS enquiries,
            (SELECT COUNT(*)::int FROM mv_rpt_quotations q
                WHERE q.enquiry_id IN (
                    SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = u.id
                ) {q_rng}) AS quotations,
            (SELECT COUNT(*)::int FROM mv_rpt_invoices i
                WHERE i.quote_id IN (
                    SELECT q.id::text FROM mv_rpt_quotations q
                    WHERE q.enquiry_id IN (
                        SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = u.id
                    )
                ) {i_rng}) AS invoices,
            (SELECT COUNT(DISTINCT e.client_id)::int FROM mv_rpt_enquiries e
                WHERE e.assigned_sales_user_id = u.id AND e.client_id IS NOT NULL {e_rng})
                AS "distinctClientsWithEnquiries",
            (SELECT COALESCE(SUM(e.target_budget), 0)::float FROM mv_rpt_enquiries e
                WHERE e.assigned_sales_user_id = u.id AND e.status_code IS DISTINCT FROM 'Closed' {e_rng})
                AS "pipelineValue",
            (SELECT COALESCE(SUM(q.final_amount), 0)::float FROM mv_rpt_quotations q
                WHERE q.status_code NOT IN ('Draft', 'Rejected') {q_rng}
                AND q.enquiry_id IN (
                    SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = u.id
                )) AS "quotedValue",
            (SELECT COALESCE(SUM(q.final_amount), 0)::float FROM mv_rpt_quotations q
                WHERE q.status_code = 'Accepted' {q_rng}
                AND q.enquiry_id IN (
                    SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = u.id
                )) AS "wonQuoteValue",
            (SELECT COALESCE(SUM(i.paid_amount), 0)::float FROM mv_rpt_invoices i
                WHERE i.payment_status_code = 'Paid' {i_rng}
                AND i.quote_id IN (
                    SELECT q.id::text FROM mv_rpt_quotations q
                    WHERE q.enquiry_id IN (
                        SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = u.id
                    )
                )) AS "collectedRevenue"
        FROM users u
        WHERE u.role IN ('sales', 'admin', 'boss')
        ORDER BY "collectedRevenue" DESC, enquiries DESC
        """,
        params,
    )
    for row in sales_leaderboard:
        enq = int(row.get("enquiries") or 0)
        quoted_enq = int(
            _scalar(
                db,
                f"""
                SELECT COUNT(DISTINCT q.enquiry_id)::int FROM mv_rpt_quotations q
                WHERE q.enquiry_id IN (
                    SELECT id FROM mv_rpt_enquiries e WHERE e.assigned_sales_user_id = :uid {e_rng}
                ) {q_rng}
                """,
                {**params, "uid": row["userId"]},
            )
            or 0
        )
        row["conversionRate"] = round((quoted_enq / enq) * 1000, 1) / 10 if enq else 0
        row["clientsInPeriod"] = row.get("distinctClientsWithEnquiries") or 0

    pricing_load = _rows(
        db,
        f"""
        SELECT epu.user_id AS "userId", COUNT(DISTINCT epu.enquiry_id)::int AS count
        FROM enquiry_pricing_users epu
        JOIN mv_rpt_enquiries e ON e.id = epu.enquiry_id
        WHERE 1=1 {e_rng} {sales_clause_e}
        GROUP BY epu.user_id ORDER BY count DESC
        """,
        params,
    )

    out = {
        "preset": resolved_preset,
        "range": {
            "from": start.isoformat() if start else None,
            "to": end.isoformat() if end else None,
        },
        "kpis": k,
        "salesLeaderboard": sales_leaderboard,
        "byService": group_enq("serviceType"),
        "byTemplate": group_enq("enquiryTemplate"),
        "byStatus": group_enq("status"),
        "quoteStatus": quote_status,
        "invPay": inv_pay,
        "trend": trend,
        "topClients": top_clients,
        "overdue": overdue_obj,
        "aging": aging,
        "funnel": funnel,
        "quoteOutcomes": quote_outcomes,
        "pricingLoad": pricing_load,
        "byShipment": group_enq("shipmentType"),
        "bySalesChannel": group_enq("salesChannel"),
        "byCustomerType": group_enq("customerType"),
        "topOrigins": group_enq("originCountry")[:14],
        "topDests": group_enq("destCountry")[:14],
    }
    cache_set(ck, out, ttl=get_settings().reports_cache_ttl_seconds)
    return out
