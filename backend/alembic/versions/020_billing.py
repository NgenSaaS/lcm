"""Billing, invites, onboarding tables

Revision ID: 020_billing
Revises: 019_audit_events
"""
from __future__ import annotations

from typing import Union

from alembic import op
from sqlalchemy import text

revision: str = "020_billing"
down_revision: Union[str, None] = "019_audit_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Escape ``:true`` / ``:false`` in JSON so SQLAlchemy does not treat them as bind params.
    op.execute(
        text(
            r"""
        CREATE TABLE IF NOT EXISTS plans (
            code VARCHAR(64) PRIMARY KEY,
            name VARCHAR(128) NOT NULL,
            seat_limit INT NOT NULL DEFAULT 5,
            features JSONB NOT NULL DEFAULT '{}',
            stripe_price_id VARCHAR(128),
            sort_order INT NOT NULL DEFAULT 0
        );
        INSERT INTO plans (code, name, seat_limit, features, sort_order) VALUES
          ('starter', 'Starter', 5,
            '{"bulk_import"\:true,"branding"\:true,"reports"\:false,"api_access"\:false,"sso"\:false,"audit_log"\:true}'::jsonb, 10),
          ('growth', 'Growth', 20,
            '{"bulk_import"\:true,"branding"\:true,"reports"\:true,"api_access"\:false,"sso"\:false,"audit_log"\:true}'::jsonb, 20),
          ('business', 'Business', 100,
            '{"bulk_import"\:true,"branding"\:true,"reports"\:true,"api_access"\:true,"sso"\:true,"audit_log"\:true}'::jsonb, 30)
        ON CONFLICT (code) DO NOTHING;

        CREATE TABLE IF NOT EXISTS tenant_subscriptions (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
            plan_code VARCHAR(64) NOT NULL REFERENCES plans(code) ON DELETE RESTRICT,
            status VARCHAR(32) NOT NULL DEFAULT 'trialing',
            stripe_customer_id VARCHAR(128),
            stripe_subscription_id VARCHAR(128),
            current_period_end TIMESTAMPTZ,
            trial_ends_at TIMESTAMPTZ,
            grace_until TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS usage_counters (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            metric VARCHAR(64) NOT NULL,
            period_key VARCHAR(32) NOT NULL,
            value INT NOT NULL DEFAULT 0,
            CONSTRAINT uq_usage_counter UNIQUE (tenant_id, metric, period_key)
        );
        CREATE INDEX IF NOT EXISTS ix_usage_counters_tenant_id ON usage_counters (tenant_id);

        CREATE TABLE IF NOT EXISTS invites (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            email VARCHAR(255) NOT NULL,
            role VARCHAR(64) NOT NULL DEFAULT 'admin',
            token_hash VARCHAR(128) NOT NULL UNIQUE,
            expires_at TIMESTAMPTZ NOT NULL,
            accepted_at TIMESTAMPTZ,
            created_by_user_id VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_invites_tenant_id ON invites (tenant_id);

        CREATE TABLE IF NOT EXISTS tenant_onboarding (
            tenant_id VARCHAR(64) PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
            branding_done BOOLEAN NOT NULL DEFAULT FALSE,
            users_invited BOOLEAN NOT NULL DEFAULT FALSE,
            brevo_sender_done BOOLEAN NOT NULL DEFAULT FALSE,
            clients_imported BOOLEAN NOT NULL DEFAULT FALSE,
            first_enquiry BOOLEAN NOT NULL DEFAULT FALSE,
            first_quote BOOLEAN NOT NULL DEFAULT FALSE,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS stripe_webhook_events (
            id VARCHAR(128) PRIMARY KEY,
            type VARCHAR(128) NOT NULL,
            processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            payload_summary TEXT
        );

        -- Seed trial subscription for default tenant if missing
        INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status)
        SELECT 'sub_default', 't_default', 'growth', 'active'
        WHERE EXISTS (SELECT 1 FROM tenants WHERE id = 't_default')
          AND NOT EXISTS (SELECT 1 FROM tenant_subscriptions WHERE tenant_id = 't_default');

        INSERT INTO tenant_onboarding (tenant_id)
        SELECT 't_default' WHERE EXISTS (SELECT 1 FROM tenants WHERE id = 't_default')
        ON CONFLICT DO NOTHING;
        """
        )
    )

    for table in ("tenant_subscriptions", "usage_counters", "invites", "tenant_onboarding"):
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


def downgrade() -> None:
    for table in (
        "stripe_webhook_events",
        "tenant_onboarding",
        "invites",
        "usage_counters",
        "tenant_subscriptions",
        "plans",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table} CASCADE;")
