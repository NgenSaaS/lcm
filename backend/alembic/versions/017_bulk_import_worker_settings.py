"""Bulk import worker settings + cancel flag

Revision ID: 017_bulk_import_worker
Revises: 016_quick_enquiry_bot
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "017_bulk_import_worker"
down_revision: Union[str, None] = "016_quick_enquiry_bot"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS bulk_import_max_rows INT NOT NULL DEFAULT 10000;
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS bulk_import_worker_batch_size INT NOT NULL DEFAULT 20;

        ALTER TABLE bulk_import_jobs
            ADD COLUMN IF NOT EXISTS cancel_requested BOOLEAN NOT NULL DEFAULT FALSE;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE bulk_import_jobs DROP COLUMN IF EXISTS cancel_requested;
        ALTER TABLE ui_settings DROP COLUMN IF EXISTS bulk_import_worker_batch_size;
        ALTER TABLE ui_settings DROP COLUMN IF EXISTS bulk_import_max_rows;
        """
    )
