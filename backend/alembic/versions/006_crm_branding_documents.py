"""crm branding for PDF/Word document templates

Revision ID: 006_branding_docs
Revises: 005_shipments
Create Date: 2026-05-06

Singleton ``crm_branding_settings`` holds company logo URL and printable header lines
used when filling freight invoice / BL PDF templates.

"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "006_branding_docs"
down_revision: Union[str, None] = "005_shipments"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE crm_branding_settings (
            id INT PRIMARY KEY CHECK (id = 1),
            company_logo_url TEXT,
            document_header TEXT,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        INSERT INTO crm_branding_settings (id) VALUES (1);
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS crm_branding_settings")
