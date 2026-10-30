"""Add the sign-in code used for the second step."""

import sqlalchemy as sa
from alembic import op

revision = "0003_user_pin"
down_revision = "0002_user_totp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "pin_hash" not in columns:
        op.add_column("users", sa.Column("pin_hash", sa.String(length=255), nullable=True))


def downgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "pin_hash" in columns:
        with op.batch_alter_table("users") as batch:
            batch.drop_column("pin_hash")
