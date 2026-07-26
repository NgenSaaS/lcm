"""Per-tenant CRM module entitlements.

Revision ID: 023_tenant_modules
Revises: 022_platform_management
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "023_tenant_modules"
down_revision: Union[str, None] = "022_platform_management"
branch_labels = None
depends_on = None

_TOGGLEABLE = (
    "clients",
    "enquiries",
    "quotations",
    "invoices",
    "shipments",
    "client_portal",
    "reports",
    "bulk_import",
    "email_templates",
)


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_modules (
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            module_code VARCHAR(64) NOT NULL,
            enabled BOOLEAN NOT NULL DEFAULT TRUE,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_by VARCHAR(64),
            PRIMARY KEY (tenant_id, module_code)
        );
        CREATE INDEX IF NOT EXISTS ix_tenant_modules_tenant_enabled
            ON tenant_modules (tenant_id, enabled);

        ALTER TABLE tenant_modules ENABLE ROW LEVEL SECURITY;
        ALTER TABLE tenant_modules FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON tenant_modules;
        CREATE POLICY tenant_isolation ON tenant_modules
          FOR ALL
          USING (
            tenant_id = current_setting('app.tenant_id', true)
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
            OR current_setting('app.tenant_id', true) = '__platform__'
          )
          WITH CHECK (
            tenant_id = current_setting('app.tenant_id', true)
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
            OR current_setting('app.tenant_id', true) = '__platform__'
          );
        """
    )
    # Backfill: all existing tenants get every toggleable module enabled.
    for code in _TOGGLEABLE:
        op.execute(
            f"""
            INSERT INTO tenant_modules (tenant_id, module_code, enabled)
            SELECT t.id, '{code}', TRUE
            FROM tenants t
            ON CONFLICT (tenant_id, module_code) DO NOTHING;
            """
        )


def downgrade() -> None:
    op.execute(
        """
        DROP POLICY IF EXISTS tenant_isolation ON tenant_modules;
        ALTER TABLE tenant_modules NO FORCE ROW LEVEL SECURITY;
        ALTER TABLE tenant_modules DISABLE ROW LEVEL SECURITY;
        DROP INDEX IF EXISTS ix_tenant_modules_tenant_enabled;
        DROP TABLE IF EXISTS tenant_modules;
        """
    )
