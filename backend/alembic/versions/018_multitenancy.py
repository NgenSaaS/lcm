"""Multi-tenancy: tenants table, tenant_id columns, per-tenant settings, RLS

Revision ID: 018_multitenancy
Revises: 017_bulk_import_worker
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "018_multitenancy"
down_revision: Union[str, None] = "017_bulk_import_worker"
branch_labels = None
depends_on = None

DEFAULT_TENANT_ID = "t_default"
DEFAULT_TENANT_SLUG = "default"

_TENANT_TABLES = (
    "users",
    "clients",
    "enquiries",
    "enquiry_cargo_lines",
    "enquiry_line_items",
    "enquiry_line_item_pricing_users",
    "enquiry_pricing_users",
    "enquiry_service_tags",
    "enquiry_pricing_quotes",
    "quotations",
    "quotation_items",
    "invoices",
    "invoice_items",
    "shipments",
    "email_templates",
    "bulk_import_jobs",
)


def upgrade() -> None:
    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS tenants (
            id VARCHAR(64) PRIMARY KEY,
            slug VARCHAR(63) NOT NULL UNIQUE,
            name TEXT NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            plan VARCHAR(64),
            trial_ends_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT tenants_status_chk CHECK (status IN ('active','suspended','provisioning'))
        );
        CREATE INDEX IF NOT EXISTS ix_tenants_slug ON tenants (slug);
        CREATE INDEX IF NOT EXISTS ix_tenants_status ON tenants (status);

        INSERT INTO tenants (id, slug, name, status)
        VALUES ('{DEFAULT_TENANT_ID}', '{DEFAULT_TENANT_SLUG}', 'Default Workspace', 'active')
        ON CONFLICT (id) DO NOTHING;
        """
    )

    for table in _TENANT_TABLES:
        nullable = "NULL" if table == "users" else "NULL"
        op.execute(
            f"""
            ALTER TABLE {table} ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) {nullable};
            UPDATE {table} SET tenant_id = '{DEFAULT_TENANT_ID}' WHERE tenant_id IS NULL;
            """
        )
        if table != "users":
            op.execute(f"ALTER TABLE {table} ALTER COLUMN tenant_id SET NOT NULL;")
        op.execute(
            f"""
            DO $$ BEGIN
              ALTER TABLE {table}
                ADD CONSTRAINT fk_{table}_tenant
                FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
            CREATE INDEX IF NOT EXISTS ix_{table}_tenant_id ON {table} (tenant_id);
            """
        )

    op.execute(
        f"""
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE;

        -- Replace global email uniqueness with per-tenant uniqueness
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;
        DROP INDEX IF EXISTS users_email_key;
        DROP INDEX IF EXISTS ix_users_email;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_email
          ON users (tenant_id, email)
          WHERE tenant_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_platform_email
          ON users (email)
          WHERE tenant_id IS NULL AND is_platform_admin = TRUE;
        CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);

        -- One portal user per CRM client within a tenant
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_portal_client
          ON users (tenant_id, client_id)
          WHERE role = 'client_portal' AND client_id IS NOT NULL;
        """
    )

    # Settings: migrate singleton id=1 → tenant_id PK
    for settings_table in (
        "brevo_settings",
        "ui_settings",
        "crm_branding_settings",
        "demo_seed_marker",
    ):
        op.execute(
            f"""
            ALTER TABLE {settings_table} ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64);
            UPDATE {settings_table} SET tenant_id = '{DEFAULT_TENANT_ID}' WHERE tenant_id IS NULL;
            ALTER TABLE {settings_table} DROP CONSTRAINT IF EXISTS {settings_table}_singleton_chk;
            ALTER TABLE {settings_table} DROP CONSTRAINT IF EXISTS {settings_table}_pkey;
            ALTER TABLE {settings_table} DROP COLUMN IF EXISTS id;
            ALTER TABLE {settings_table} ALTER COLUMN tenant_id SET NOT NULL;
            DO $$ BEGIN
              ALTER TABLE {settings_table}
                ADD CONSTRAINT {settings_table}_pkey PRIMARY KEY (tenant_id);
            EXCEPTION WHEN invalid_table_definition THEN NULL;
            END $$;
            DO $$ BEGIN
              ALTER TABLE {settings_table}
                ADD CONSTRAINT fk_{settings_table}_tenant
                FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
            """
        )

    # Ensure default tenant has settings rows even if tables were empty
    op.execute(
        f"""
        INSERT INTO brevo_settings (tenant_id) VALUES ('{DEFAULT_TENANT_ID}')
        ON CONFLICT (tenant_id) DO NOTHING;
        INSERT INTO ui_settings (tenant_id) VALUES ('{DEFAULT_TENANT_ID}')
        ON CONFLICT (tenant_id) DO NOTHING;
        INSERT INTO crm_branding_settings (tenant_id) VALUES ('{DEFAULT_TENANT_ID}')
        ON CONFLICT (tenant_id) DO NOTHING;
        INSERT INTO demo_seed_marker (tenant_id) VALUES ('{DEFAULT_TENANT_ID}')
        ON CONFLICT (tenant_id) DO NOTHING;
        """
    )

    # Row-Level Security policies
    rls_tables = list(_TENANT_TABLES) + [
        "brevo_settings",
        "ui_settings",
        "crm_branding_settings",
        "demo_seed_marker",
    ]
    for table in rls_tables:
        # users: platform admins (tenant_id NULL) visible when app.tenant_id is empty/'__platform__'
        if table == "users":
            using = (
                "tenant_id = current_setting('app.tenant_id', true) "
                "OR (tenant_id IS NULL AND current_setting('app.tenant_id', true) = '__platform__') "
                "OR current_setting('app.tenant_id', true) = '' "
                "OR current_setting('app.tenant_id', true) IS NULL"
            )
            # During migration / bootstrap without SET LOCAL, allow all so ops aren't locked out.
            # App always sets app.tenant_id on request paths.
        else:
            using = (
                "tenant_id = current_setting('app.tenant_id', true) "
                "OR current_setting('app.tenant_id', true) = '' "
                "OR current_setting('app.tenant_id', true) IS NULL"
            )
        op.execute(
            f"""
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
            DROP POLICY IF EXISTS tenant_isolation ON {table};
            CREATE POLICY tenant_isolation ON {table}
              FOR ALL
              USING ({using})
              WITH CHECK (
                tenant_id = current_setting('app.tenant_id', true)
                OR current_setting('app.tenant_id', true) = ''
                OR current_setting('app.tenant_id', true) IS NULL
                OR (tenant_id IS NULL AND current_setting('app.tenant_id', true) = '__platform__')
              );
            """
        )


def downgrade() -> None:
    rls_tables = list(_TENANT_TABLES) + [
        "brevo_settings",
        "ui_settings",
        "crm_branding_settings",
        "demo_seed_marker",
    ]
    for table in rls_tables:
        op.execute(
            f"""
            DROP POLICY IF EXISTS tenant_isolation ON {table};
            ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;
            ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;
            """
        )

    for settings_table in (
        "brevo_settings",
        "ui_settings",
        "crm_branding_settings",
        "demo_seed_marker",
    ):
        op.execute(
            f"""
            ALTER TABLE {settings_table} ADD COLUMN IF NOT EXISTS id INT;
            UPDATE {settings_table} SET id = 1 WHERE id IS NULL;
            ALTER TABLE {settings_table} DROP CONSTRAINT IF EXISTS {settings_table}_pkey;
            ALTER TABLE {settings_table} DROP CONSTRAINT IF EXISTS fk_{settings_table}_tenant;
            ALTER TABLE {settings_table} DROP COLUMN IF EXISTS tenant_id;
            ALTER TABLE {settings_table} ALTER COLUMN id SET NOT NULL;
            ALTER TABLE {settings_table} ADD PRIMARY KEY (id);
            """
        )

    op.execute(
        """
        DROP INDEX IF EXISTS uq_users_tenant_portal_client;
        DROP INDEX IF EXISTS uq_users_platform_email;
        DROP INDEX IF EXISTS uq_users_tenant_email;
        ALTER TABLE users DROP COLUMN IF EXISTS is_platform_admin;
        """
    )

    for table in _TENANT_TABLES:
        op.execute(
            f"""
            ALTER TABLE {table} DROP CONSTRAINT IF EXISTS fk_{table}_tenant;
            DROP INDEX IF EXISTS ix_{table}_tenant_id;
            ALTER TABLE {table} DROP COLUMN IF EXISTS tenant_id;
            """
        )

    op.execute("DROP TABLE IF EXISTS tenants;")
