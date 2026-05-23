"""Create and refresh reporting materialized views."""
from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.engine import Engine

_log = logging.getLogger(__name__)

_MV_NAMES = (
    "mv_rpt_enquiries",
    "mv_rpt_quotations",
    "mv_rpt_invoices",
    "mv_rpt_clients",
)

_CREATE_MV_SQL = """
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_enquiries AS
SELECT
    e.id, e.created_at, e.status_code, e.client_id, e.assigned_sales_user_id,
    e.target_budget, e.service_type_code, e.enquiry_template, e.shipment_type_code,
    e.enquiry_source_code AS source_code, e.sales_channel, e.customer_type_code,
    e.origin_country_code, e.dest_country_code
FROM enquiries e;
CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_enquiries_id ON mv_rpt_enquiries (id);
CREATE INDEX IF NOT EXISTS ix_mv_rpt_enquiries_created ON mv_rpt_enquiries (created_at DESC);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_quotations AS
SELECT q.id, q.created_at, q.status_code, q.client_id, q.enquiry_id, q.final_amount
FROM quotations q;
CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_quotations_id ON mv_rpt_quotations (id);
CREATE INDEX IF NOT EXISTS ix_mv_rpt_quotations_created ON mv_rpt_quotations (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_mv_rpt_quotations_enquiry ON mv_rpt_quotations (enquiry_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_invoices AS
SELECT
    i.id, i.created_at, i.due_date, i.client_id, i.quote_id_text AS quote_id,
    i.total_amount, i.paid_amount, i.due_amount, i.payment_status_code, i.payment_method
FROM invoices i;
CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_invoices_id ON mv_rpt_invoices (id);
CREATE INDEX IF NOT EXISTS ix_mv_rpt_invoices_created ON mv_rpt_invoices (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_mv_rpt_invoices_client ON mv_rpt_invoices (client_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_clients AS
SELECT c.id, c.created_at, c.client_name, c.company_name FROM clients c;
CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_clients_id ON mv_rpt_clients (id);
"""


def ensure_report_materialized_views(engine: Engine) -> None:
    with engine.begin() as conn:
        hit = conn.execute(
            text("SELECT 1 FROM pg_matviews WHERE matviewname = 'mv_rpt_enquiries' LIMIT 1")
        ).first()
        if not hit:
            for stmt in _CREATE_MV_SQL.split(";"):
                s = stmt.strip()
                if s:
                    conn.execute(text(s))
    refresh_report_materialized_views(engine, concurrent=False)


def refresh_report_materialized_views(engine: Engine, *, concurrent: bool = True) -> None:
    with engine.begin() as conn:
        for name in _MV_NAMES:
            try:
                if concurrent:
                    conn.execute(text(f"REFRESH MATERIALIZED VIEW CONCURRENTLY {name}"))
                else:
                    conn.execute(text(f"REFRESH MATERIALIZED VIEW {name}"))
            except Exception:
                _log.warning("CONCURRENT refresh failed for %s, retrying blocking", name, exc_info=True)
                conn.execute(text(f"REFRESH MATERIALIZED VIEW {name}"))
