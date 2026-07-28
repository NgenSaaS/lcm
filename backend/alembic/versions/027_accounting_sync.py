"""Alembic: accounting sync settings, outbox, remote ID map.

Revision ID: 027_accounting_sync
Revises: 026_compliance_toolkit
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "027_accounting_sync"
down_revision: Union[str, None] = "026_compliance_toolkit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS accounting_sync_settings (
            tenant_id VARCHAR(64) PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
            provider VARCHAR(32) NOT NULL DEFAULT 'none',
            enabled BOOLEAN NOT NULL DEFAULT false,
            sync_mode VARCHAR(32) NOT NULL DEFAULT 'on_paid',
            realm_id VARCHAR(128),
            org_id VARCHAR(128),
            data_center VARCHAR(16),
            access_token_encrypted TEXT,
            refresh_token_encrypted TEXT,
            account_mappings JSONB,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS accounting_sync_outbox (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            event VARCHAR(64) NOT NULL,
            entity_type VARCHAR(32) NOT NULL,
            entity_id VARCHAR(64) NOT NULL,
            idempotency_key VARCHAR(191) NOT NULL,
            payload_json JSONB,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            next_retry_at TIMESTAMPTZ,
            provider VARCHAR(32),
            remote_id VARCHAR(128),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_accounting_outbox_idempotency UNIQUE (tenant_id, idempotency_key)
        );
        CREATE INDEX IF NOT EXISTS ix_accounting_outbox_tenant_status
            ON accounting_sync_outbox (tenant_id, status);
        CREATE INDEX IF NOT EXISTS ix_accounting_outbox_next_retry
            ON accounting_sync_outbox (next_retry_at);

        CREATE TABLE IF NOT EXISTS accounting_remote_ids (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            provider VARCHAR(32) NOT NULL,
            entity_type VARCHAR(32) NOT NULL,
            local_id VARCHAR(64) NOT NULL,
            remote_id VARCHAR(128) NOT NULL,
            remote_meta JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_accounting_remote UNIQUE (tenant_id, provider, entity_type, local_id)
        );
        CREATE INDEX IF NOT EXISTS ix_accounting_remote_tenant
            ON accounting_remote_ids (tenant_id);
        """
    )
    op.execute(
        """
        ALTER TABLE accounting_sync_settings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE accounting_sync_settings FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS accounting_sync_settings_tenant_isolation ON accounting_sync_settings;
        CREATE POLICY accounting_sync_settings_tenant_isolation ON accounting_sync_settings
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );

        ALTER TABLE accounting_sync_outbox ENABLE ROW LEVEL SECURITY;
        ALTER TABLE accounting_sync_outbox FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS accounting_sync_outbox_tenant_isolation ON accounting_sync_outbox;
        CREATE POLICY accounting_sync_outbox_tenant_isolation ON accounting_sync_outbox
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );

        ALTER TABLE accounting_remote_ids ENABLE ROW LEVEL SECURITY;
        ALTER TABLE accounting_remote_ids FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS accounting_remote_ids_tenant_isolation ON accounting_remote_ids;
        CREATE POLICY accounting_remote_ids_tenant_isolation ON accounting_remote_ids
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS accounting_remote_ids;
        DROP TABLE IF EXISTS accounting_sync_outbox;
        DROP TABLE IF EXISTS accounting_sync_settings;
        """
    )
