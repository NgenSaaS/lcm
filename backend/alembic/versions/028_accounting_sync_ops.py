"""Alembic: accounting sync last_sync + amendment lock columns.

Revision ID: 028_accounting_sync_ops
Revises: 027_accounting_sync
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "028_accounting_sync_ops"
down_revision: Union[str, None] = "027_accounting_sync"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE accounting_sync_settings
            ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS last_sync_status VARCHAR(32),
            ADD COLUMN IF NOT EXISTS last_sync_error TEXT,
            ADD COLUMN IF NOT EXISTS block_synced_edits BOOLEAN NOT NULL DEFAULT true;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE accounting_sync_settings
            DROP COLUMN IF EXISTS last_sync_at,
            DROP COLUMN IF EXISTS last_sync_status,
            DROP COLUMN IF EXISTS last_sync_error,
            DROP COLUMN IF EXISTS block_synced_edits;
        """
    )
