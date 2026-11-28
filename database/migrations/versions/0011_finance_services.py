"""Finance services: company payment catalogue, payments, budget, subscriptions."""

import sqlalchemy as sa
from alembic import op

revision = "0011_finance_services"
down_revision = "0010_org_cin_gst"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    tables = set(sa.inspect(conn).get_table_names())

    if "finance_services" not in tables:
        op.create_table(
            "finance_services",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "organization_id",
                sa.Integer(),
                sa.ForeignKey("organizations.id"),
                nullable=False,
            ),
            sa.Column("service_key", sa.String(length=80), nullable=False),
            sa.Column("name", sa.String(length=150), nullable=False),
            sa.Column("description", sa.Text()),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("configured", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("autopay_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("reminder_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("amount", sa.Numeric(18, 2)),
            sa.Column("billing_cycle", sa.String(length=30)),
            sa.Column("next_due_date", sa.DateTime(timezone=True)),
            sa.Column("provider_name", sa.String(length=150)),
            sa.Column("account_reference", sa.String(length=255)),
            sa.Column("metadata", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint(
                "organization_id", "service_key", name="uq_finance_service_org_key"
            ),
        )
        op.create_index(
            "ix_finance_services_organization_id",
            "finance_services",
            ["organization_id"],
        )

    if "finance_service_payments" not in tables:
        op.create_table(
            "finance_service_payments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "organization_id",
                sa.Integer(),
                sa.ForeignKey("organizations.id"),
                nullable=False,
            ),
            sa.Column(
                "service_id",
                sa.Integer(),
                sa.ForeignKey("finance_services.id"),
                nullable=False,
            ),
            sa.Column("amount", sa.Numeric(18, 2), nullable=False),
            sa.Column("status", sa.String(length=24), nullable=False),
            sa.Column("payment_method", sa.String(length=50), nullable=False),
            sa.Column("autopay", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("due_date", sa.DateTime(timezone=True)),
            sa.Column("paid_at", sa.DateTime(timezone=True)),
            sa.Column("reference", sa.String(length=150)),
            sa.Column("description", sa.Text()),
            sa.Column("ledger_transaction_id", sa.String(length=150)),
            sa.Column("created_at", sa.DateTime(timezone=True)),
        )
        op.create_index(
            "ix_finance_service_payments_organization_id",
            "finance_service_payments",
            ["organization_id"],
        )
        op.create_index(
            "ix_finance_service_payments_service_id",
            "finance_service_payments",
            ["service_id"],
        )

    if "corporate_budgets" not in tables:
        op.create_table(
            "corporate_budgets",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "organization_id",
                sa.Integer(),
                sa.ForeignKey("organizations.id"),
                nullable=False,
                unique=True,
            ),
            sa.Column(
                "annual_budget",
                sa.Numeric(18, 2),
                nullable=False,
                server_default=sa.text("0"),
            ),
            sa.Column(
                "monthly_budget",
                sa.Numeric(18, 2),
                nullable=False,
                server_default=sa.text("0"),
            ),
            sa.Column(
                "spent_this_month",
                sa.Numeric(18, 2),
                nullable=False,
                server_default=sa.text("0"),
            ),
            sa.Column(
                "spent_this_year",
                sa.Numeric(18, 2),
                nullable=False,
                server_default=sa.text("0"),
            ),
            sa.Column("period_month", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("period_year", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )
        op.create_index(
            "ix_corporate_budgets_organization_id",
            "corporate_budgets",
            ["organization_id"],
        )

    if "finance_software_subscriptions" not in tables:
        op.create_table(
            "finance_software_subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "organization_id",
                sa.Integer(),
                sa.ForeignKey("organizations.id"),
                nullable=False,
            ),
            sa.Column("provider_name", sa.String(length=150), nullable=False),
            sa.Column("plan_name", sa.String(length=150)),
            sa.Column("seats", sa.Integer(), nullable=False, server_default=sa.text("1")),
            sa.Column("amount", sa.Numeric(18, 2), nullable=False),
            sa.Column(
                "billing_cycle",
                sa.String(length=30),
                nullable=False,
                server_default="monthly",
            ),
            sa.Column("next_due_date", sa.DateTime(timezone=True)),
            sa.Column("autopay_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("reminder_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("account_reference", sa.String(length=255)),
            sa.Column(
                "status", sa.String(length=24), nullable=False, server_default="active"
            ),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )
        op.create_index(
            "ix_finance_software_subscriptions_organization_id",
            "finance_software_subscriptions",
            ["organization_id"],
        )


def downgrade() -> None:
    op.drop_table("finance_software_subscriptions")
    op.drop_table("corporate_budgets")
    op.drop_table("finance_service_payments")
    op.drop_table("finance_services")
