"""Add authenticator fields for accounts created before two-step verification."""

import sqlalchemy as sa
from alembic import op

revision = "0002_user_totp"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "totp_secret" not in columns:
        op.add_column("users", sa.Column("totp_secret", sa.String(length=255), nullable=True))
    if "totp_enabled" not in columns:
        op.add_column(
            "users",
            sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        )


def downgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    with op.batch_alter_table("users") as batch:
        if "totp_enabled" in columns:
            batch.drop_column("totp_enabled")
        if "totp_secret" in columns:
            batch.drop_column("totp_secret")
