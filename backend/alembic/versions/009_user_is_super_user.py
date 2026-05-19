"""Add is_super_user for admin settings access

Revision ID: 009_super_user
Revises: 008_password_policy
Create Date: 2026-05-19

"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "009_super_user"
down_revision: Union[str, None] = "008_password_policy"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS is_super_user BOOLEAN NOT NULL DEFAULT FALSE;
        """
    )
    op.execute(
        """
        UPDATE users
        SET is_super_user = TRUE
        WHERE role = 'admin' AND id = 'u_admin';
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS is_super_user;")
