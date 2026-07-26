"""Make the first workspace the protected platform-management tenant.

Revision ID: 022_platform_management
Revises: 021_p2_p4
"""
from __future__ import annotations

from typing import Union

from alembic import op

revision: str = "022_platform_management"
down_revision: Union[str, None] = "021_p2_p4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE tenants
        SET name = 'Platform Management'
        WHERE id = 't_default' AND name = 'Default Workspace';

        -- The first super admin of the first tenant owns the control plane.
        UPDATE users
        SET is_platform_admin = TRUE
        WHERE id = (
            SELECT id
            FROM users
            WHERE tenant_id = 't_default'
              AND role = 'admin'
              AND is_super_user = TRUE
            ORDER BY created_at, id
            LIMIT 1
        );

        -- Platform mode can authenticate platform operators whether they are
        -- attached to the management tenant (new model) or tenant-less (legacy).
        DROP POLICY IF EXISTS tenant_isolation ON users;
        CREATE POLICY tenant_isolation ON users
          FOR ALL
          USING (
            tenant_id = current_setting('app.tenant_id', true)
            OR (
              current_setting('app.tenant_id', true) = '__platform__'
              AND (is_platform_admin = TRUE OR tenant_id IS NULL)
            )
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
          )
          WITH CHECK (
            tenant_id = current_setting('app.tenant_id', true)
            OR (
              current_setting('app.tenant_id', true) = '__platform__'
              AND (is_platform_admin = TRUE OR tenant_id IS NULL)
            )
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
          );
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE users
        SET is_platform_admin = FALSE
        WHERE tenant_id = 't_default' AND is_platform_admin = TRUE;

        DROP POLICY IF EXISTS tenant_isolation ON users;
        CREATE POLICY tenant_isolation ON users
          FOR ALL
          USING (
            tenant_id = current_setting('app.tenant_id', true)
            OR (
              tenant_id IS NULL
              AND current_setting('app.tenant_id', true) = '__platform__'
            )
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
          )
          WITH CHECK (
            tenant_id = current_setting('app.tenant_id', true)
            OR (
              tenant_id IS NULL
              AND current_setting('app.tenant_id', true) = '__platform__'
            )
            OR current_setting('app.tenant_id', true) = ''
            OR current_setting('app.tenant_id', true) IS NULL
          );
        """
    )
