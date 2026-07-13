"""Immutable audit_logs table

Revision ID: 018_audit_logs
Revises: 017_bulk_import_worker
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "018_audit_logs"
down_revision: Union[str, None] = "017_bulk_import_worker"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS audit_logs (
            id BIGSERIAL PRIMARY KEY,
            occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            actor_user_id VARCHAR(64),
            actor_email VARCHAR(255),
            action VARCHAR(32) NOT NULL,
            entity_type VARCHAR(64) NOT NULL,
            entity_id VARCHAR(128),
            ip_address VARCHAR(64),
            user_agent TEXT,
            summary TEXT,
            changes JSONB
        );
        CREATE INDEX IF NOT EXISTS ix_audit_logs_occurred_at ON audit_logs (occurred_at DESC);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_entity ON audit_logs (entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_actor ON audit_logs (actor_user_id);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action);
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS audit_logs CASCADE;")
