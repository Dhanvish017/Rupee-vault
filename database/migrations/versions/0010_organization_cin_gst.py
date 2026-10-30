"""Add CIN and GST numbers to organizations."""

import sqlalchemy as sa
from alembic import op

revision = "0010_org_cin_gst"
down_revision = "0009_rules"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    columns = {col["name"] for col in sa.inspect(conn).get_columns("organizations")}
    with op.batch_alter_table("organizations") as batch:
        if "cin_number" not in columns:
            batch.add_column(sa.Column("cin_number", sa.String(length=32), nullable=True))
        if "gst_number" not in columns:
            batch.add_column(sa.Column("gst_number", sa.String(length=20), nullable=True))


def downgrade() -> None:
    conn = op.get_bind()
    columns = {col["name"] for col in sa.inspect(conn).get_columns("organizations")}
    with op.batch_alter_table("organizations") as batch:
        if "gst_number" in columns:
            batch.drop_column("gst_number")
        if "cin_number" in columns:
            batch.drop_column("cin_number")
