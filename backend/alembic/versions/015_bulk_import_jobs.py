"""Bulk import jobs + ui_settings.bulk_import_sync_limit

Revision ID: 015_bulk_import
Revises: 014_ui_app_tour
Create Date: 2026-06-24

"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "015_bulk_import"
down_revision: Union[str, None] = "014_ui_app_tour"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS bulk_import_jobs (
            id VARCHAR(64) PRIMARY KEY,
            entity_type VARCHAR(32) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'queued',
            file_name TEXT NOT NULL,
            source_file_path TEXT NOT NULL,
            rejection_file_path TEXT,
            total_rows INT NOT NULL DEFAULT 0,
            processed_rows INT NOT NULL DEFAULT 0,
            success_count INT NOT NULL DEFAULT 0,
            rejected_count INT NOT NULL DEFAULT 0,
            created_by_user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
            error_message TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            started_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_bulk_import_jobs_status_created
            ON bulk_import_jobs (status, created_at DESC);
        """
    )
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS bulk_import_sync_limit INT NOT NULL DEFAULT 50;
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE ui_settings DROP COLUMN IF EXISTS bulk_import_sync_limit;")
    op.execute("DROP TABLE IF EXISTS bulk_import_jobs;")
