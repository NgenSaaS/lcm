"""Materialized views for heavy reporting (refresh periodically).

Revision ID: 012_report_mv
Revises: 011_list_views
Create Date: 2026-05-22

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "012_report_mv"
down_revision: Union[str, None] = "011_list_views"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_enquiries AS
        SELECT
            e.id,
            e.created_at,
            e.status_code,
            e.client_id,
            e.assigned_sales_user_id,
            e.target_budget,
            e.service_type_code,
            e.enquiry_template,
            e.shipment_type_code,
            e.enquiry_source_code AS source_code,
            e.sales_channel,
            e.customer_type_code,
            e.origin_country_code,
            e.dest_country_code
        FROM enquiries e;

        CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_enquiries_id ON mv_rpt_enquiries (id);
        CREATE INDEX IF NOT EXISTS ix_mv_rpt_enquiries_created ON mv_rpt_enquiries (created_at DESC);

        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_quotations AS
        SELECT
            q.id,
            q.created_at,
            q.status_code,
            q.client_id,
            q.enquiry_id,
            q.final_amount
        FROM quotations q;

        CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_quotations_id ON mv_rpt_quotations (id);
        CREATE INDEX IF NOT EXISTS ix_mv_rpt_quotations_created ON mv_rpt_quotations (created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_mv_rpt_quotations_enquiry ON mv_rpt_quotations (enquiry_id);

        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_invoices AS
        SELECT
            i.id,
            i.created_at,
            i.due_date,
            i.client_id,
            i.quote_id_text AS quote_id,
            i.total_amount,
            i.paid_amount,
            i.due_amount,
            i.payment_status_code,
            i.payment_method
        FROM invoices i;

        CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_invoices_id ON mv_rpt_invoices (id);
        CREATE INDEX IF NOT EXISTS ix_mv_rpt_invoices_created ON mv_rpt_invoices (created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_mv_rpt_invoices_client ON mv_rpt_invoices (client_id);

        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_rpt_clients AS
        SELECT c.id, c.created_at, c.client_name, c.company_name
        FROM clients c;

        CREATE UNIQUE INDEX IF NOT EXISTS ix_mv_rpt_clients_id ON mv_rpt_clients (id);
        """
    )
    op.execute(
        """
        REFRESH MATERIALIZED VIEW mv_rpt_enquiries;
        REFRESH MATERIALIZED VIEW mv_rpt_quotations;
        REFRESH MATERIALIZED VIEW mv_rpt_invoices;
        REFRESH MATERIALIZED VIEW mv_rpt_clients;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP MATERIALIZED VIEW IF EXISTS mv_rpt_clients;
        DROP MATERIALIZED VIEW IF EXISTS mv_rpt_invoices;
        DROP MATERIALIZED VIEW IF EXISTS mv_rpt_quotations;
        DROP MATERIALIZED VIEW IF EXISTS mv_rpt_enquiries;
        """
    )
