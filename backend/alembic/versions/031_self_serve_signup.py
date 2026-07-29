"""Alembic: pending_signups + audit_requests for self-serve GA.

Revision ID: 031_self_serve_signup
Revises: 030_tenant_mode_ttl
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "031_self_serve_signup"
down_revision: Union[str, None] = "030_tenant_mode_ttl"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS pending_signups (
            id VARCHAR(64) PRIMARY KEY,
            email VARCHAR(320) NOT NULL,
            company_name TEXT NOT NULL,
            slug VARCHAR(63) NOT NULL,
            admin_name VARCHAR(255) NOT NULL DEFAULT '',
            token_hash VARCHAR(128) NOT NULL UNIQUE,
            tos_accepted_at TIMESTAMPTZ NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            consumed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_pending_signups_email ON pending_signups (email);"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_pending_signups_slug ON pending_signups (slug);"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS audit_requests (
            id VARCHAR(64) PRIMARY KEY,
            company_name TEXT NOT NULL,
            contact_name VARCHAR(255) NOT NULL,
            contact_email VARCHAR(320) NOT NULL,
            nda_accepted BOOLEAN NOT NULL DEFAULT FALSE,
            rfp_deadline VARCHAR(64),
            scope_note TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            tenant_id VARCHAR(64),
            reject_reason TEXT,
            reviewed_at TIMESTAMPTZ,
            reviewed_by VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_audit_requests_email ON audit_requests (contact_email);"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_audit_requests_status ON audit_requests (status);"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS audit_requests;")
    op.execute("DROP TABLE IF EXISTS pending_signups;")
