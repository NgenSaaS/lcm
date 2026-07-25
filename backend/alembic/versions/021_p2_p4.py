"""P2–P4 trust, API, privacy, inbound, analytics tables

Revision ID: 021_p2_p4
Revises: 020_billing
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "021_p2_p4"
down_revision: Union[str, None] = "020_billing"
branch_labels = None
depends_on = None


def _rls(table: str) -> None:
    op.execute(
        f"""
        ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON {table};
        CREATE POLICY tenant_isolation ON {table}
          FOR ALL
          USING (
            tenant_id = current_setting('app.tenant_id', true)
            OR current_setting('app.tenant_id', true) IN ('', '__platform__')
            OR current_setting('app.tenant_id', true) IS NULL
          )
          WITH CHECK (
            tenant_id = current_setting('app.tenant_id', true)
            OR current_setting('app.tenant_id', true) IN ('', '__platform__')
            OR current_setting('app.tenant_id', true) IS NULL
          );
        """
    )


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS custom_domain VARCHAR(255);
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS domain_verification_token VARCHAR(128);
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS domain_verified_at TIMESTAMPTZ;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ;
        CREATE UNIQUE INDEX IF NOT EXISTS ix_tenants_custom_domain
          ON tenants (custom_domain) WHERE custom_domain IS NOT NULL;

        CREATE TABLE IF NOT EXISTS user_mfa_secrets (
            user_id VARCHAR(64) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            tenant_id VARCHAR(64) REFERENCES tenants(id) ON DELETE CASCADE,
            secret_encrypted TEXT NOT NULL,
            enabled BOOLEAN NOT NULL DEFAULT FALSE,
            enabled_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_user_mfa_secrets_tenant_id ON user_mfa_secrets (tenant_id);

        CREATE TABLE IF NOT EXISTS user_sessions (
            id VARCHAR(64) PRIMARY KEY,
            jti VARCHAR(64) NOT NULL UNIQUE,
            user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            tenant_id VARCHAR(64) REFERENCES tenants(id) ON DELETE CASCADE,
            ip VARCHAR(64),
            user_agent VARCHAR(512),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            revoked_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_user_sessions_user_id ON user_sessions (user_id);
        CREATE INDEX IF NOT EXISTS ix_user_sessions_tenant_id ON user_sessions (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_user_sessions_jti ON user_sessions (jti);

        CREATE TABLE IF NOT EXISTS tenant_identity_providers (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
            issuer VARCHAR(512) NOT NULL,
            client_id VARCHAR(255) NOT NULL,
            client_secret_encrypted TEXT NOT NULL,
            scopes VARCHAR(512) NOT NULL DEFAULT 'openid email profile',
            enabled BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS api_keys (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            name VARCHAR(128) NOT NULL,
            key_prefix VARCHAR(16) NOT NULL,
            key_hash VARCHAR(128) NOT NULL UNIQUE,
            scopes JSONB NOT NULL DEFAULT '[]',
            expires_at TIMESTAMPTZ,
            last_used_at TIMESTAMPTZ,
            created_by_user_id VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            revoked_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_api_keys_tenant_id ON api_keys (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_api_keys_key_prefix ON api_keys (key_prefix);

        CREATE TABLE IF NOT EXISTS webhooks (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            url VARCHAR(1024) NOT NULL,
            secret_encrypted TEXT NOT NULL,
            events JSONB NOT NULL DEFAULT '[]',
            enabled BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_webhooks_tenant_id ON webhooks (tenant_id);

        CREATE TABLE IF NOT EXISTS webhook_deliveries (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            webhook_id VARCHAR(64) NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
            event VARCHAR(128) NOT NULL,
            payload_json JSONB,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            attempts INT NOT NULL DEFAULT 0,
            next_retry_at TIMESTAMPTZ,
            last_error TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            delivered_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_tenant_id ON webhook_deliveries (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_webhook_id ON webhook_deliveries (webhook_id);

        CREATE TABLE IF NOT EXISTS privacy_jobs (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            job_type VARCHAR(32) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'queued',
            requested_by_user_id VARCHAR(64),
            artifact_path TEXT,
            error_message TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            completed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS ix_privacy_jobs_tenant_id ON privacy_jobs (tenant_id);

        CREATE TABLE IF NOT EXISTS inbound_messages (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            message_id VARCHAR(255),
            from_email VARCHAR(255),
            subject VARCHAR(512),
            body_text TEXT,
            mime_path TEXT,
            parse_status VARCHAR(32) NOT NULL DEFAULT 'received',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_inbound_messages_tenant_id ON inbound_messages (tenant_id);

        CREATE TABLE IF NOT EXISTS enquiry_drafts (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            source_message_id VARCHAR(64) REFERENCES inbound_messages(id) ON DELETE SET NULL,
            proposed_json JSONB,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            reviewed_by_user_id VARCHAR(64),
            enquiry_id VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_enquiry_drafts_tenant_id ON enquiry_drafts (tenant_id);

        CREATE TABLE IF NOT EXISTS analytics_events (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) REFERENCES tenants(id) ON DELETE CASCADE,
            event VARCHAR(128) NOT NULL,
            user_id VARCHAR(64),
            properties JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_analytics_events_tenant_id ON analytics_events (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_analytics_events_event ON analytics_events (event);
        CREATE INDEX IF NOT EXISTS ix_analytics_events_created_at ON analytics_events (created_at);

        CREATE TABLE IF NOT EXISTS nps_responses (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            user_id VARCHAR(64) NOT NULL,
            score INT NOT NULL,
            comment TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_nps_responses_tenant_id ON nps_responses (tenant_id);
        """
    )

    for table in (
        "user_mfa_secrets",
        "user_sessions",
        "tenant_identity_providers",
        "api_keys",
        "webhooks",
        "webhook_deliveries",
        "privacy_jobs",
        "inbound_messages",
        "enquiry_drafts",
        "analytics_events",
        "nps_responses",
    ):
        _rls(table)


def downgrade() -> None:
    for table in (
        "nps_responses",
        "analytics_events",
        "enquiry_drafts",
        "inbound_messages",
        "privacy_jobs",
        "webhook_deliveries",
        "webhooks",
        "api_keys",
        "tenant_identity_providers",
        "user_sessions",
        "user_mfa_secrets",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table} CASCADE;")
    op.execute(
        """
        ALTER TABLE tenants DROP COLUMN IF EXISTS custom_domain;
        ALTER TABLE tenants DROP COLUMN IF EXISTS domain_verification_token;
        ALTER TABLE tenants DROP COLUMN IF EXISTS domain_verified_at;
        ALTER TABLE tenants DROP COLUMN IF EXISTS legal_hold;
        ALTER TABLE tenants DROP COLUMN IF EXISTS deletion_scheduled_at;
        """
    )
