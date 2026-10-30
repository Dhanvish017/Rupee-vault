"""Employee insurance policies, documents, and claim-support requests."""

import sqlalchemy as sa
from alembic import op

revision = "0007_employee_insurance"
down_revision = "0006_payment_idempotency"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "insurance_policies" not in tables:
        op.create_table(
            "insurance_policies",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("insurance_type", sa.String(length=24), nullable=False),
            sa.Column("insurer", sa.String(length=160), nullable=False),
            sa.Column("policy_name", sa.String(length=160), nullable=False),
            sa.Column("policy_number", sa.String(length=80), nullable=False),
            sa.Column("coverage_amount", sa.Numeric(14, 2), nullable=False),
            sa.Column("premium", sa.Numeric(14, 2), nullable=False),
            sa.Column("start_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("expiry_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("status", sa.String(length=24), nullable=False),
            sa.Column("nominee_name", sa.String(length=160)),
            sa.Column("nominee_relation", sa.String(length=80)),
            sa.Column("nominee_contact", sa.String(length=160)),
            sa.Column("insurer_contact", sa.String(length=240), nullable=False),
            sa.Column("claims_url", sa.String(length=500), nullable=False),
            sa.Column("claims_instructions", sa.Text(), nullable=False),
            sa.Column("renewal_reminder_days", sa.Integer(), nullable=False),
            sa.Column("simulated", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("organization_id", "policy_number", name="uq_insurance_org_policy_number"),
        )
        op.create_index("ix_insurance_policies_organization_id", "insurance_policies", ["organization_id"])
        op.create_index("ix_insurance_policies_employee_id", "insurance_policies", ["employee_id"])

    if "insurance_claim_support" not in tables:
        op.create_table(
            "insurance_claim_support",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("policy_id", sa.Integer(), sa.ForeignKey("insurance_policies.id"), nullable=False),
            sa.Column("claim_type", sa.String(length=80), nullable=False),
            sa.Column("incident_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("status", sa.String(length=24), nullable=False),
            sa.Column("admin_notes", sa.Text()),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_insurance_claim_support_organization_id", "insurance_claim_support", ["organization_id"])
        op.create_index("ix_insurance_claim_support_employee_id", "insurance_claim_support", ["employee_id"])
        op.create_index("ix_insurance_claim_support_policy_id", "insurance_claim_support", ["policy_id"])

    if "insurance_documents" not in tables:
        op.create_table(
            "insurance_documents",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("policy_id", sa.Integer(), sa.ForeignKey("insurance_policies.id"), nullable=False),
            sa.Column("claim_support_id", sa.Integer(), sa.ForeignKey("insurance_claim_support.id")),
            sa.Column("kind", sa.String(length=32), nullable=False),
            sa.Column("original_name", sa.String(length=200), nullable=False),
            sa.Column("stored_name", sa.String(length=200), nullable=False),
            sa.Column("content_type", sa.String(length=120), nullable=False),
            sa.Column("size_bytes", sa.Integer(), nullable=False),
            sa.Column("uploaded_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_insurance_documents_organization_id", "insurance_documents", ["organization_id"])
        op.create_index("ix_insurance_documents_policy_id", "insurance_documents", ["policy_id"])
        op.create_index("ix_insurance_documents_claim_support_id", "insurance_documents", ["claim_support_id"])


def downgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "insurance_documents" in tables:
        op.drop_table("insurance_documents")
    if "insurance_claim_support" in tables:
        op.drop_table("insurance_claim_support")
    if "insurance_policies" in tables:
        op.drop_table("insurance_policies")
