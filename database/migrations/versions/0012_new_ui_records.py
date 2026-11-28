"""New React UI organization-scoped JSON records.

Revision ID: 0012_new_ui_records
Revises: 0011_finance_services
"""

import sqlalchemy as sa
from alembic import op

revision = "0012_new_ui_records"
down_revision = "0011_finance_services"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    tables = set(sa.inspect(conn).get_table_names())
    if "new_ui_records" in tables:
        return
    op.create_table(
        "new_ui_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), nullable=False),
        sa.Column("collection", sa.String(length=64), nullable=False),
        sa.Column("record_id", sa.String(length=128), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint(
            "organization_id", "collection", "record_id", name="uq_new_ui_record_key"
        ),
    )
    op.create_index("ix_new_ui_records_organization_id", "new_ui_records", ["organization_id"])
    op.create_index("ix_new_ui_records_collection", "new_ui_records", ["collection"])
    op.create_index("ix_new_ui_records_record_id", "new_ui_records", ["record_id"])


def downgrade() -> None:
    op.drop_table("new_ui_records")
