"""Alembic: tenants.mode / expires_at / created_via for self-serve GA.

Revision ID: 030_tenant_mode_ttl
Revises: 029_shipment_service_type
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "030_tenant_mode_ttl"
down_revision: Union[str, None] = "029_shipment_service_type"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE tenants
            ADD COLUMN IF NOT EXISTS mode VARCHAR(32) NOT NULL DEFAULT 'production';
        """
    )
    op.execute(
        """
        ALTER TABLE tenants
            ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
        """
    )
    op.execute(
        """
        ALTER TABLE tenants
            ADD COLUMN IF NOT EXISTS created_via VARCHAR(32) NOT NULL DEFAULT 'platform';
        """
    )
    op.execute(
        """
        DO $$ BEGIN
          ALTER TABLE tenants
            ADD CONSTRAINT tenants_mode_chk
            CHECK (mode IN ('sandbox', 'audit', 'production'));
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
        """
    )
    op.execute(
        """
        DO $$ BEGIN
          ALTER TABLE tenants
            ADD CONSTRAINT tenants_created_via_chk
            CHECK (created_via IN ('self_serve', 'platform', 'convert'));
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
        """
    )
    # Backfill TTL from tenant.trial_ends_at then subscription trial
    op.execute(
        """
        UPDATE tenants
        SET expires_at = trial_ends_at
        WHERE expires_at IS NULL
          AND trial_ends_at IS NOT NULL;
        """
    )
    op.execute(
        """
        UPDATE tenants t
        SET expires_at = s.trial_ends_at
        FROM tenant_subscriptions s
        WHERE s.tenant_id = t.id
          AND t.expires_at IS NULL
          AND s.trial_ends_at IS NOT NULL
          AND s.status = 'trialing';
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_tenants_expires_at ON tenants (expires_at)
        WHERE expires_at IS NOT NULL;
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_tenants_expires_at;")
    op.execute("ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_created_via_chk;")
    op.execute("ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_mode_chk;")
    op.execute("ALTER TABLE tenants DROP COLUMN IF EXISTS created_via;")
    op.execute("ALTER TABLE tenants DROP COLUMN IF EXISTS expires_at;")
    op.execute("ALTER TABLE tenants DROP COLUMN IF EXISTS mode;")
