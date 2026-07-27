"""Alembic: freight_payment_intents + notification_outbox + doc_extract_jobs.

Revision ID: 024_post68_integrations
Revises: 023_tenant_modules
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "024_post68_integrations"
down_revision: Union[str, None] = "023_tenant_modules"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS freight_payment_intents (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            invoice_id VARCHAR(64) NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
            provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
            provider_ref VARCHAR(128),
            amount NUMERIC(14, 2) NOT NULL,
            currency VARCHAR(8) NOT NULL DEFAULT 'INR',
            status VARCHAR(32) NOT NULL DEFAULT 'created',
            payment_url TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            paid_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_freight_payment_intents_tenant_id
            ON freight_payment_intents (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_freight_payment_intents_invoice_id
            ON freight_payment_intents (invoice_id);
        CREATE INDEX IF NOT EXISTS ix_freight_payment_intents_provider_ref
            ON freight_payment_intents (provider_ref);

        CREATE TABLE IF NOT EXISTS notification_outbox (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            channel VARCHAR(32) NOT NULL,
            template_code VARCHAR(64) NOT NULL,
            to_address VARCHAR(255) NOT NULL,
            payload_json JSONB,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            sent_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_notification_outbox_tenant_status
            ON notification_outbox (tenant_id, status);

        CREATE TABLE IF NOT EXISTS doc_extract_jobs (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            filename VARCHAR(512),
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            result_json JSONB,
            error TEXT,
            created_by VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            completed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_doc_extract_jobs_tenant_id
            ON doc_extract_jobs (tenant_id);
        """
    )
    # RLS policies (match 018 pattern when app.tenant_id is set)
    op.execute(
        """
        ALTER TABLE freight_payment_intents ENABLE ROW LEVEL SECURITY;
        ALTER TABLE freight_payment_intents FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS freight_payment_intents_tenant_isolation ON freight_payment_intents;
        CREATE POLICY freight_payment_intents_tenant_isolation ON freight_payment_intents
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );

        ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;
        ALTER TABLE notification_outbox FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS notification_outbox_tenant_isolation ON notification_outbox;
        CREATE POLICY notification_outbox_tenant_isolation ON notification_outbox
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );

        ALTER TABLE doc_extract_jobs ENABLE ROW LEVEL SECURITY;
        ALTER TABLE doc_extract_jobs FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS doc_extract_jobs_tenant_isolation ON doc_extract_jobs;
        CREATE POLICY doc_extract_jobs_tenant_isolation ON doc_extract_jobs
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS doc_extract_jobs;
        DROP TABLE IF EXISTS notification_outbox;
        DROP TABLE IF EXISTS freight_payment_intents;
        """
    )
