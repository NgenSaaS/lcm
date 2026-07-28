"""Alembic: ui_settings.strict_compliance_validation for compliance toolkit.

Revision ID: 026_compliance_toolkit
Revises: 025_customs_partner
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "026_compliance_toolkit"
down_revision: Union[str, None] = "025_customs_partner"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings
            ADD COLUMN IF NOT EXISTS strict_compliance_validation BOOLEAN NOT NULL DEFAULT false;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE ui_settings DROP COLUMN IF EXISTS strict_compliance_validation;
        """
    )
