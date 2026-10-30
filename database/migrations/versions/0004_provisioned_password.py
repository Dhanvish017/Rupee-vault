"""Store the temporary password set when a super admin provisions an account."""

import sqlalchemy as sa
from alembic import op

revision = "0004_provisioned_password"
down_revision = "0003_user_pin"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "provisioned_password" not in columns:
        op.add_column("users", sa.Column("provisioned_password", sa.String(length=128), nullable=True))


def downgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "provisioned_password" in columns:
        with op.batch_alter_table("users") as batch:
            batch.drop_column("provisioned_password")
