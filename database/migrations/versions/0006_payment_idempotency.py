"""Idempotency receipts for the payment gateway."""

import sqlalchemy as sa
from alembic import op

revision = "0006_payment_idempotency"
down_revision = "0005_merchant_reviews_bookings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "payment_idempotency" not in tables:
        op.create_table(
            "payment_idempotency",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("idempotency_key", sa.String(length=128), nullable=False),
            sa.Column("http_status", sa.Integer(), nullable=False),
            sa.Column("code", sa.String(length=40), nullable=False),
            sa.Column("response", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("organization_id", "user_id", "idempotency_key", name="uq_payment_idempotency"),
        )
        op.create_index("ix_payment_idempotency_organization_id", "payment_idempotency", ["organization_id"])
        op.create_index("ix_payment_idempotency_user_id", "payment_idempotency", ["user_id"])


def downgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "payment_idempotency" in tables:
        op.drop_table("payment_idempotency")
