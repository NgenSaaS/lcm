"""Audit events table + RLS

Revision ID: 019_audit_events
Revises: 018_multitenancy
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "019_audit_events"
down_revision: Union[str, None] = "018_multitenancy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS audit_events (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) REFERENCES tenants(id) ON DELETE CASCADE,
            actor_user_id VARCHAR(64),
            action VARCHAR(128) NOT NULL,
            resource_type VARCHAR(64),
            resource_id VARCHAR(64),
            ip VARCHAR(64),
            request_id VARCHAR(64),
            metadata JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_audit_events_tenant_id ON audit_events (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_audit_events_action ON audit_events (action);
        CREATE INDEX IF NOT EXISTS ix_audit_events_created_at ON audit_events (created_at);
        CREATE INDEX IF NOT EXISTS ix_audit_events_actor_user_id ON audit_events (actor_user_id);

        ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
        ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation ON audit_events;
        CREATE POLICY tenant_isolation ON audit_events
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
            OR tenant_id IS NULL
          );
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP POLICY IF EXISTS tenant_isolation ON audit_events;
        DROP TABLE IF EXISTS audit_events;
        """
    )
