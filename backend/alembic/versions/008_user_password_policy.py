"""User password policy — must_change_password, password_changed_at

Revision ID: 008_password_policy
Revises: 007_app_branding
Create Date: 2026-05-19

"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "008_password_policy"
down_revision: Union[str, None] = "007_app_branding"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            DROP COLUMN IF EXISTS password_changed_at,
            DROP COLUMN IF EXISTS must_change_password;
        """
    )
