"""Employee feedback and slot bookings for allowed merchants."""

import sqlalchemy as sa
from alembic import op

revision = "0005_merchant_reviews_bookings"
down_revision = "0004_provisioned_password"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "merchant_reviews" not in tables:
        op.create_table(
            "merchant_reviews",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("merchant_id", sa.Integer(), sa.ForeignKey("merchants.id"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("rating", sa.Integer(), nullable=False),
            sa.Column("comment", sa.Text(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("merchant_id", "user_id", name="uq_review_merchant_user"),
        )
        op.create_index("ix_merchant_reviews_organization_id", "merchant_reviews", ["organization_id"])
        op.create_index("ix_merchant_reviews_merchant_id", "merchant_reviews", ["merchant_id"])
    if "merchant_bookings" not in tables:
        op.create_table(
            "merchant_bookings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("merchant_id", sa.Integer(), sa.ForeignKey("merchants.id"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("slot_date", sa.String(length=10), nullable=False),
            sa.Column("slot", sa.String(length=40), nullable=False),
            sa.Column("guests", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("note", sa.String(length=240), nullable=True),
            sa.Column("status", sa.String(length=24), nullable=False, server_default="booked"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_merchant_bookings_organization_id", "merchant_bookings", ["organization_id"])
        op.create_index("ix_merchant_bookings_merchant_id", "merchant_bookings", ["merchant_id"])
        op.create_index("ix_merchant_bookings_user_id", "merchant_bookings", ["user_id"])


def downgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "merchant_bookings" in tables:
        op.drop_table("merchant_bookings")
    if "merchant_reviews" in tables:
        op.drop_table("merchant_reviews")
