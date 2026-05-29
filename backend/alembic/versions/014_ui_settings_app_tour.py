"""Add app_tour_enabled to ui_settings

Revision ID: 014_ui_app_tour
Revises: 013_list_client_name
Create Date: 2026-05-29

"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "014_ui_app_tour"
down_revision: Union[str, None] = "013_list_client_name"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS app_tour_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            DROP COLUMN IF EXISTS app_tour_enabled;
        """
    )
