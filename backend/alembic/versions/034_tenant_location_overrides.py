"""Tenant-scoped custom state/city location overrides.

Revision ID: 034_tenant_location_overrides
Revises: 033_carrier_intel
Create Date: 2026-08-10
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "034_tenant_location_overrides"
down_revision = "033_carrier_intel"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tenant_location_overrides",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("country_code", sa.String(length=8), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
    )
    op.create_index(
        "ix_tenant_location_overrides_tenant",
        "tenant_location_overrides",
        ["tenant_id"],
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_tenant_location_overrides_name
        ON tenant_location_overrides (tenant_id, kind, country_code, lower(name))
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_tenant_location_overrides_name")
    op.drop_index("ix_tenant_location_overrides_tenant", table_name="tenant_location_overrides")
    op.drop_table("tenant_location_overrides")
