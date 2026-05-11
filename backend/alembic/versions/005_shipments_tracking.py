"""shipments tracking + client_portal role + users.client_id

Revision ID: 005_shipments
Revises: 004_normalize
Create Date: 2026-04-29

Adds ``lk_shipment_tracking_status``, ``shipments`` table, ``client_portal`` user role,
and optional ``users.client_id`` for portal logins.
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "005_shipments"
down_revision: Union[str, None] = "004_normalize"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE lk_shipment_tracking_status (
            code VARCHAR(64) PRIMARY KEY,
            label VARCHAR(255) NOT NULL,
            sort_order INT NOT NULL DEFAULT 0
        );
        INSERT INTO lk_shipment_tracking_status (code, label, sort_order) VALUES
            ('to_be_picked_up', 'To be picked up', 10),
            ('loaded', 'Loaded', 20),
            ('in_transit', 'In transit', 30),
            ('delivered', 'Delivered', 40),
            ('delayed', 'Delayed', 50)
        ON CONFLICT (code) DO NOTHING;

        INSERT INTO lk_user_role (code, label, sort_order) VALUES
            ('client_portal', 'Client portal', 50)
        ON CONFLICT (code) DO NOTHING;

        ALTER TABLE users ADD COLUMN IF NOT EXISTS client_id VARCHAR(64)
            REFERENCES clients(id) ON DELETE SET NULL;

        CREATE INDEX IF NOT EXISTS ix_users_client_id ON users(client_id);

        CREATE TABLE shipments (
            id VARCHAR(64) PRIMARY KEY,
            tracking_public_id VARCHAR(64) NOT NULL UNIQUE,
            client_id VARCHAR(64) NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
            invoice_id VARCHAR(64) NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
            status_code VARCHAR(64) NOT NULL REFERENCES lk_shipment_tracking_status(code)
                ON DELETE RESTRICT,
            location_label TEXT,
            latitude NUMERIC(11, 7),
            longitude NUMERIC(11, 7),
            last_status_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_shipments_client_id ON shipments(client_id);
        CREATE INDEX IF NOT EXISTS ix_shipments_tracking_public_id ON shipments(tracking_public_id);
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS shipments CASCADE;
        ALTER TABLE users DROP COLUMN IF EXISTS client_id;
        DELETE FROM lk_user_role WHERE code = 'client_portal';
        DROP TABLE IF EXISTS lk_shipment_tracking_status CASCADE;
        """
    )
