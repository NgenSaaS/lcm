"""Alembic: shipments.service_type_code for mode reporting.

Revision ID: 029_shipment_service_type
Revises: 028_accounting_sync_ops
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "029_shipment_service_type"
down_revision: Union[str, None] = "028_accounting_sync_ops"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE shipments
            ADD COLUMN IF NOT EXISTS service_type_code VARCHAR(32);
        """
    )
    # Backfill from linked enquiry when invoice ↔ quotation ↔ enquiry chain exists
    op.execute(
        """
        UPDATE shipments s
        SET service_type_code = e.service_type_code
        FROM invoices i
        JOIN quotations q
          ON q.tenant_id = i.tenant_id
         AND (
               q.id = i.quote_id_text
            OR q.quote_id = i.quote_id_text
           )
        JOIN enquiries e ON e.id = q.enquiry_id
        WHERE s.invoice_id = i.id
          AND s.service_type_code IS NULL
          AND e.service_type_code IS NOT NULL;
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_shipments_service_type_code
            ON shipments (tenant_id, service_type_code);
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_shipments_service_type_code;")
    op.execute("ALTER TABLE shipments DROP COLUMN IF EXISTS service_type_code;")
