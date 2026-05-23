"""Indexes for large-scale list pagination (keyset + ORDER BY).

Revision ID: 010_list_perf
Revises: 009_super_user
Create Date: 2026-05-22

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "010_list_perf"
down_revision: Union[str, None] = "009_super_user"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_clients_created_at_id
            ON clients (created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_enquiries_created_at_id
            ON enquiries (created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_quotations_created_at_id
            ON quotations (created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_invoices_created_at_id
            ON invoices (created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_shipments_updated_at_id
            ON shipments (updated_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS ix_users_role_email_id
            ON users (role, email, id);
        CREATE INDEX IF NOT EXISTS ix_enquiries_assigned_sales
            ON enquiries (assigned_sales_user_id)
            WHERE assigned_sales_user_id IS NOT NULL;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS ix_enquiries_assigned_sales;
        DROP INDEX IF EXISTS ix_users_role_email_id;
        DROP INDEX IF EXISTS ix_shipments_updated_at_id;
        DROP INDEX IF EXISTS ix_invoices_created_at_id;
        DROP INDEX IF EXISTS ix_quotations_created_at_id;
        DROP INDEX IF EXISTS ix_enquiries_created_at_id;
        DROP INDEX IF EXISTS ix_clients_created_at_id;
        """
    )
