"""Alembic: customs_jobs + customs_partner_settings + clients.iec_code.

Revision ID: 025_customs_partner
Revises: 024_post68_integrations
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "025_customs_partner"
down_revision: Union[str, None] = "024_post68_integrations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE clients ADD COLUMN IF NOT EXISTS iec_code VARCHAR(32);

        CREATE TABLE IF NOT EXISTS customs_partner_settings (
            tenant_id VARCHAR(64) PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
            provider VARCHAR(32) NOT NULL DEFAULT 'manual',
            enabled BOOLEAN NOT NULL DEFAULT true,
            handoff_url TEXT,
            portal_url_template TEXT,
            webhook_secret_encrypted TEXT,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS customs_jobs (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            enquiry_id VARCHAR(64) REFERENCES enquiries(id) ON DELETE SET NULL,
            shipment_id VARCHAR(64) REFERENCES shipments(id) ON DELETE SET NULL,
            client_id VARCHAR(64) REFERENCES clients(id) ON DELETE SET NULL,
            direction VARCHAR(16) NOT NULL DEFAULT 'import',
            status VARCHAR(32) NOT NULL DEFAULT 'draft',
            provider VARCHAR(32) NOT NULL DEFAULT 'manual',
            partner_job_id VARCHAR(128),
            bill_of_entry_no VARCHAR(64),
            shipping_bill_no VARCHAR(64),
            icegate_ref VARCHAR(128),
            cha_name TEXT,
            iec_code VARCHAR(32),
            payload_snapshot JSONB,
            doc_checklist JSONB,
            status_history JSONB,
            notes TEXT,
            created_by VARCHAR(64),
            handed_off_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_customs_jobs_tenant_id ON customs_jobs (tenant_id);
        CREATE INDEX IF NOT EXISTS ix_customs_jobs_status ON customs_jobs (status);
        CREATE INDEX IF NOT EXISTS ix_customs_jobs_enquiry_id ON customs_jobs (enquiry_id);
        CREATE INDEX IF NOT EXISTS ix_customs_jobs_shipment_id ON customs_jobs (shipment_id);
        CREATE INDEX IF NOT EXISTS ix_customs_jobs_client_id ON customs_jobs (client_id);
        """
    )
    op.execute(
        """
        ALTER TABLE customs_jobs ENABLE ROW LEVEL SECURITY;
        ALTER TABLE customs_jobs FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS customs_jobs_tenant_isolation ON customs_jobs;
        CREATE POLICY customs_jobs_tenant_isolation ON customs_jobs
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );

        ALTER TABLE customs_partner_settings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE customs_partner_settings FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS customs_partner_settings_tenant_isolation ON customs_partner_settings;
        CREATE POLICY customs_partner_settings_tenant_isolation ON customs_partner_settings
            USING (
                current_setting('app.tenant_id', true) = ''
                OR tenant_id = current_setting('app.tenant_id', true)
            );
        """
    )
    # Refresh v_clients to expose iecCode
    op.execute(
        """
        CREATE OR REPLACE VIEW v_clients AS
        SELECT
            c.id,
            c.created_at,
            c.updated_at,
            jsonb_build_object(
                'id', c.id,
                'clientName', c.client_name,
                'companyName', c.company_name,
                'logoUrl', c.logo_url,
                'logoAlt', c.logo_alt,
                'email', c.email,
                'phone', c.phone,
                'alternatePhone', c.alternate_phone,
                'address', c.address,
                'city', c.city,
                'state', c.state,
                'country', c.country_code,
                'gstTaxId', c.gst_tax_id,
                'iecCode', c.iec_code,
                'industry', c.industry,
                'contactPersonName', c.contact_person_name,
                'contactPersonRole', c.contact_person_role,
                'contactPersonEmail', c.contact_person_email,
                'notes', c.notes,
                'status', c.status,
                'createdAt', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) AS data
        FROM clients c;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP POLICY IF EXISTS customs_jobs_tenant_isolation ON customs_jobs;
        DROP TABLE IF EXISTS customs_jobs;
        DROP POLICY IF EXISTS customs_partner_settings_tenant_isolation ON customs_partner_settings;
        DROP TABLE IF EXISTS customs_partner_settings;
        ALTER TABLE clients DROP COLUMN IF EXISTS iec_code;
        """
    )
