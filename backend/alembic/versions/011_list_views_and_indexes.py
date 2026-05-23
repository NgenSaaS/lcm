"""Slim list views + filter/sort indexes for large tables.

Revision ID: 011_list_views
Revises: 010_list_perf
Create Date: 2026-05-22

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "011_list_views"
down_revision: Union[str, None] = "010_list_perf"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.bootstrap_db import _LIST_VIEWS

    conn = op.get_bind()
    for _name, sql in _LIST_VIEWS:
        conn.execute(text(sql))
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_enquiries_status_created
            ON enquiries (status_code, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_enquiries_sales_created
            ON enquiries (assigned_sales_user_id, created_at DESC)
            WHERE assigned_sales_user_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS ix_quotations_status_created
            ON quotations (status_code, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_invoices_payment_created
            ON invoices (payment_status_code, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_clients_status_created
            ON clients (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_enquiry_pricing_users_enquiry
            ON enquiry_pricing_users (enquiry_id);
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS ix_enquiry_pricing_users_enquiry;
        DROP INDEX IF EXISTS ix_clients_status_created;
        DROP INDEX IF EXISTS ix_invoices_payment_created;
        DROP INDEX IF EXISTS ix_quotations_status_created;
        DROP INDEX IF EXISTS ix_enquiries_sales_created;
        DROP INDEX IF EXISTS ix_enquiries_status_created;
        DROP VIEW IF EXISTS v_invoices_list;
        DROP VIEW IF EXISTS v_quotations_list;
        DROP VIEW IF EXISTS v_enquiries_list;
        """
    )
