"""tenant appearance_settings for web Theme Manager + mobile Boss console sync

Revision ID: 032_appearance_settings
Revises: 031_self_serve_signup
Create Date: 2026-07-30
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "032_appearance_settings"
down_revision = "031_self_serve_signup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "appearance_settings",
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("theme_id", sa.String(length=64), nullable=False, server_default="freightDesk"),
        sa.Column("color_mode", sa.String(length=16), nullable=False, server_default="light"),
        sa.Column("font_pair_id", sa.String(length=64), nullable=True),
        sa.Column("density", sa.String(length=32), nullable=False, server_default="comfortable"),
        sa.Column("animation_speed", sa.String(length=16), nullable=False, server_default="normal"),
        sa.Column("primary_override", sa.String(length=32), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("tenant_id"),
    )


def downgrade() -> None:
    op.drop_table("appearance_settings")
