"""Persist Settings → Document numbering on ui_settings

Revision ID: 015_document_numbering
Revises: 014_ui_app_tour
Create Date: 2026-06-20

"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "015_document_numbering"
down_revision: Union[str, None] = "014_ui_app_tour"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS code_conventions JSONB,
            ADD COLUMN IF NOT EXISTS code_counters JSONB;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            DROP COLUMN IF EXISTS code_counters,
            DROP COLUMN IF EXISTS code_conventions;
        """
    )
