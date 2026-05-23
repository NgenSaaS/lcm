"""Re-create slim list views with clientName for list tables.

Revision ID: 013_list_client_name
Revises: 012_report_mvs
Create Date: 2026-05-22

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "013_list_client_name"
down_revision: Union[str, None] = "012_report_mv"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.bootstrap_db import _LIST_VIEWS

    conn = op.get_bind()
    for _name, sql in _LIST_VIEWS:
        conn.execute(text(sql))


def downgrade() -> None:
    pass
