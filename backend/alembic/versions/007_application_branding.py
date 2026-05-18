"""application name, logo, favicon on crm_branding_settings

Revision ID: 007_app_branding
Revises: 006_branding_docs
Create Date: 2026-05-18

"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "007_app_branding"
down_revision: Union[str, None] = "006_branding_docs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE crm_branding_settings
            ADD COLUMN IF NOT EXISTS application_name TEXT,
            ADD COLUMN IF NOT EXISTS application_logo_url TEXT,
            ADD COLUMN IF NOT EXISTS favicon_url TEXT;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE crm_branding_settings
            DROP COLUMN IF EXISTS application_name,
            DROP COLUMN IF EXISTS application_logo_url,
            DROP COLUMN IF EXISTS favicon_url;
        """
    )
