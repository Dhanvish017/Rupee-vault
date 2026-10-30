"""Expand merchants into a full travel registry with verification fields."""

import sqlalchemy as sa
from alembic import op

revision = "0008_merchant_registry"
down_revision = "0007_employee_insurance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    columns = {col["name"] for col in sa.inspect(conn).get_columns("merchants")}
    additions = [
        ("provider_merchant_id", sa.Column("provider_merchant_id", sa.String(length=120))),
        ("category", sa.Column("category", sa.String(length=24), server_default="other", nullable=False)),
        ("mcc_channel_verified", sa.Column("mcc_channel_verified", sa.Boolean(), server_default=sa.false(), nullable=False)),
        ("city", sa.Column("city", sa.String(length=120))),
        ("address", sa.Column("address", sa.String(length=320))),
        ("payment_provider", sa.Column("payment_provider", sa.String(length=120))),
        ("data_source", sa.Column("data_source", sa.String(length=80))),
        (
            "verification_status",
            sa.Column("verification_status", sa.String(length=32), server_default="PENDING_VERIFICATION", nullable=False),
        ),
        ("company_approval", sa.Column("company_approval", sa.String(length=24), server_default="PENDING", nullable=False)),
        ("is_active", sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False)),
        ("lat", sa.Column("lat", sa.String(length=24))),
        ("lng", sa.Column("lng", sa.String(length=24))),
    ]
    for name, column in additions:
        if name not in columns:
            op.add_column("merchants", column)

    # Backfill legacy rows: verified merchants become company-verified+approved.
    # SQLite stores booleans as 0/1; PostgreSQL needs true/false.
    dialect = conn.dialect.name
    verified_true = "TRUE" if dialect == "postgresql" else "1"
    active_true = "TRUE" if dialect == "postgresql" else "1"
    channel_false = "FALSE" if dialect == "postgresql" else "0"
    op.execute(
        sa.text(
            f"""
            UPDATE merchants
            SET category = CASE
                WHEN mcc = '4511' THEN 'airlines'
                WHEN mcc = '7011' THEN 'hotels'
                WHEN mcc = '4121' THEN 'cabs'
                ELSE COALESCE(category, 'other')
            END,
            verification_status = CASE WHEN verified IS {verified_true} OR verified = {verified_true}
                THEN 'VERIFIED' ELSE 'PENDING_VERIFICATION' END,
            company_approval = CASE WHEN verified IS {verified_true} OR verified = {verified_true}
                THEN 'APPROVED' ELSE 'PENDING' END,
            is_active = {active_true},
            mcc_channel_verified = {channel_false},
            data_source = COALESCE(data_source, 'legacy')
            """
        )
    )


def downgrade() -> None:
    conn = op.get_bind()
    columns = {col["name"] for col in sa.inspect(conn).get_columns("merchants")}
    for name in (
        "lng", "lat", "is_active", "company_approval", "verification_status",
        "data_source", "payment_provider", "address", "city", "mcc_channel_verified",
        "category", "provider_merchant_id",
    ):
        if name in columns:
            op.drop_column("merchants", name)
