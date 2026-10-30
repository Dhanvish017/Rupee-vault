"""Rule engine support: merchant registry fields, MCC catalogue, events, evaluations."""

import sqlalchemy as sa
from alembic import op

revision = "0009_rules"
down_revision = "0008_merchant_registry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    merchant_cols = {col["name"] for col in sa.inspect(conn).get_columns("merchants")}
    for name, column in [
        ("pin_code", sa.Column("pin_code", sa.String(length=6))),
        ("upi_vpa", sa.Column("upi_vpa", sa.String(length=120))),
        ("receiving_account", sa.Column("receiving_account", sa.String(length=120))),
        ("password_hash", sa.Column("password_hash", sa.String(length=255))),
        ("idempotency_key", sa.Column("idempotency_key", sa.String(length=128))),
        ("created_at", sa.Column("created_at", sa.DateTime(timezone=True))),
        ("updated_at", sa.Column("updated_at", sa.DateTime(timezone=True))),
        ("verified_at", sa.Column("verified_at", sa.DateTime(timezone=True))),
    ]:
        if name not in merchant_cols:
            op.add_column("merchants", column)

    # Backfill receiving accounts for existing merchants.
    op.execute(
        sa.text(
            """
            UPDATE merchants
            SET receiving_account = COALESCE(receiving_account, 'merchant-recv:' || merchant_code),
                created_at = COALESCE(created_at, CURRENT_TIMESTAMP),
                updated_at = COALESCE(updated_at, CURRENT_TIMESTAMP)
            """
        )
    )

    tables = set(sa.inspect(conn).get_table_names())
    if "mcc_categories" not in tables:
        op.create_table(
            "mcc_categories",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id")),
            sa.Column("code", sa.String(length=4), nullable=False),
            sa.Column("label", sa.String(length=120), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("organization_id", "code", name="uq_mcc_org_code"),
        )
    if "policy_event_completions" not in tables:
        op.create_table(
            "policy_event_completions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("policy_id", sa.Integer(), sa.ForeignKey("policies.id"), nullable=False),
            sa.Column("event_type", sa.String(length=40), nullable=False),
            sa.Column("completed_at", sa.DateTime(timezone=True)),
            sa.Column("completed_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("source", sa.String(length=80), nullable=False),
            sa.Column("evidence_ref", sa.String(length=240), nullable=False),
            sa.UniqueConstraint("policy_id", "event_type", name="uq_policy_event_type"),
        )
    if "payment_evaluations" not in tables:
        op.create_table(
            "payment_evaluations",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id")),
            sa.Column("dry_run", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("approved", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("code", sa.String(length=40), nullable=False),
            sa.Column("amount_paise", sa.Integer(), nullable=False),
            sa.Column("merchant_code", sa.String(length=80)),
            sa.Column("decision", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True)),
        )

    # Partial unique indexes are dialect-specific; use table constraints cautiously.
    # SQLite may already have unique constraints from metadata create_all in tests.


def downgrade() -> None:
    op.drop_table("payment_evaluations")
    op.drop_table("policy_event_completions")
    op.drop_table("mcc_categories")
    for name in ("verified_at", "updated_at", "created_at", "idempotency_key", "password_hash", "receiving_account", "upi_vpa", "pin_code"):
        try:
            op.drop_column("merchants", name)
        except Exception:
            pass
