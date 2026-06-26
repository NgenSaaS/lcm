"""Quick enquiry bot toggle on ui_settings + lookup seeds

Revision ID: 016_quick_enquiry_bot
Revises: 015_bulk_import_jobs
Create Date: 2026-06-26

"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "016_quick_enquiry_bot"
down_revision: Union[str, None] = "015_bulk_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS quick_enquiry_bot_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        """
    )
    op.execute(
        """
        INSERT INTO lk_enquiry_source (code, label, sort_order)
        VALUES ('quick_bot', 'Quick enquiry bot', 5)
        ON CONFLICT (code) DO NOTHING;
        """
    )
    op.execute(
        """
        INSERT INTO lk_packaging_type (code, label, sort_order)
        VALUES ('sacks', 'Sacks', 25)
        ON CONFLICT (code) DO NOTHING;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            DROP COLUMN IF EXISTS quick_enquiry_bot_enabled;
        """
    )
