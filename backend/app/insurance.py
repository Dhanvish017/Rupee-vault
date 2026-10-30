"""Employee insurance helpers — display status, masking, and safe serialization."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import InsuranceClaimSupport, InsuranceDocument, InsurancePolicy, User

INSURANCE_TYPES = frozenset({"health", "accident", "life", "travel"})
POLICY_STATUSES = frozenset({"active", "pending"})
CLAIM_SUPPORT_STATUSES = frozenset({"submitted", "under_review", "resolved", "rejected"})
ALLOWED_UPLOAD_TYPES = frozenset({
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/jpg",
})
ALLOWED_UPLOAD_EXTENSIONS = frozenset({".pdf", ".png", ".jpg", ".jpeg"})
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
STORAGE_ROOT = Path(".local") / "insurance"


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def mask_policy_number(number: str) -> str:
    text = (number or "").strip()
    if len(text) <= 4:
        return "••••"
    return f"••••{text[-4:]}"


def display_status(policy: InsurancePolicy, *, now: datetime | None = None) -> str:
    """UI label: Active | Expiring Soon | Expired | Pending."""
    if policy.status == "pending":
        return "Pending"
    moment = as_utc(now or datetime.now(timezone.utc))
    expiry = as_utc(policy.expiry_date)
    if expiry <= moment:
        return "Expired"
    reminder = max(1, int(policy.renewal_reminder_days or 30))
    if expiry <= moment + timedelta(days=reminder):
        return "Expiring Soon"
    return "Active"


def money(value: Decimal | str | None) -> str:
    return format(Decimal(str(value or "0")), ".2f")


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return as_utc(value).isoformat()


def storage_dir(org_id: int, policy_id: int) -> Path:
    path = STORAGE_ROOT / str(org_id) / str(policy_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def document_path(doc: InsuranceDocument) -> Path:
    return STORAGE_ROOT / str(doc.organization_id) / str(doc.policy_id) / doc.stored_name


def serialize_document(doc: InsuranceDocument) -> dict:
    return {
        "id": doc.id,
        "kind": doc.kind,
        "original_name": doc.original_name,
        "content_type": doc.content_type,
        "size_bytes": doc.size_bytes,
        "created_at": iso(doc.created_at),
    }


def serialize_policy(
    db: Session,
    policy: InsurancePolicy,
    *,
    include_sensitive: bool,
    employee_name: str | None = None,
) -> dict:
    docs = db.scalars(
        select(InsuranceDocument)
        .where(
            InsuranceDocument.policy_id == policy.id,
            InsuranceDocument.kind == "policy_document",
        )
        .order_by(InsuranceDocument.id.desc())
    ).all()
    label = display_status(policy)
    row = {
        "id": policy.id,
        "employee_id": policy.employee_id,
        "employee_name": employee_name,
        "insurance_type": policy.insurance_type,
        "insurer": policy.insurer,
        "policy_name": policy.policy_name,
        "policy_number_masked": mask_policy_number(policy.policy_number),
        "coverage_amount": money(policy.coverage_amount),
        "premium": money(policy.premium),
        "start_date": iso(policy.start_date),
        "expiry_date": iso(policy.expiry_date),
        "status": policy.status,
        "display_status": label,
        "insurer_contact": policy.insurer_contact,
        "claims_url": policy.claims_url,
        "claims_instructions": policy.claims_instructions,
        "renewal_reminder_days": policy.renewal_reminder_days,
        "simulated": bool(policy.simulated),
        "documents": [serialize_document(doc) for doc in docs],
        "expiring_soon": label == "Expiring Soon",
        "expired": label == "Expired",
        "updated_at": iso(policy.updated_at),
    }
    if include_sensitive:
        row["policy_number"] = policy.policy_number
        row["nominee_name"] = policy.nominee_name
        row["nominee_relation"] = policy.nominee_relation
        row["nominee_contact"] = policy.nominee_contact
    else:
        row["policy_number"] = None
        row["nominee_name"] = None
        row["nominee_relation"] = None
        row["nominee_contact"] = None
        row["has_nominee"] = bool(policy.nominee_name)
    return row


def serialize_claim_support(db: Session, item: InsuranceClaimSupport) -> dict:
    policy = db.get(InsurancePolicy, item.policy_id)
    attachments = db.scalars(
        select(InsuranceDocument).where(InsuranceDocument.claim_support_id == item.id)
    ).all()
    return {
        "id": item.id,
        "policy_id": item.policy_id,
        "policy_name": policy.policy_name if policy else "—",
        "insurance_type": policy.insurance_type if policy else None,
        "employee_id": item.employee_id,
        "claim_type": item.claim_type,
        "incident_date": iso(item.incident_date),
        "description": item.description,
        "status": item.status,
        "admin_notes": item.admin_notes,
        "attachments": [serialize_document(doc) for doc in attachments],
        "created_at": iso(item.created_at),
        "updated_at": iso(item.updated_at),
        "is_internal_support": True,
        "disclaimer": (
            "This is an internal claim-support request for HR/admin help only. "
            "It is not an official insurer claim and does not mean the insurer has approved anything. "
            "Use the insurer's official claims link for verified claims."
        ),
    }


def policies_for_org(db: Session, org_id: int) -> list[InsurancePolicy]:
    return list(
        db.scalars(
            select(InsurancePolicy)
            .where(InsurancePolicy.organization_id == org_id)
            .order_by(InsurancePolicy.expiry_date.asc(), InsurancePolicy.id.desc())
        ).all()
    )


def policies_for_employee(db: Session, org_id: int, employee_id: int) -> list[InsurancePolicy]:
    return list(
        db.scalars(
            select(InsurancePolicy)
            .where(
                InsurancePolicy.organization_id == org_id,
                InsurancePolicy.employee_id == employee_id,
            )
            .order_by(InsurancePolicy.expiry_date.asc(), InsurancePolicy.id.desc())
        ).all()
    )


def employee_name_map(db: Session, org_id: int) -> dict[int, str]:
    return {
        person.id: person.full_name
        for person in db.scalars(select(User).where(User.organization_id == org_id)).all()
    }


def workspace_insurance(db: Session, org_id: int, user: User) -> dict:
    names = employee_name_map(db, org_id)
    if user.role == "employee":
        rows = policies_for_employee(db, org_id, user.id)
        support = db.scalars(
            select(InsuranceClaimSupport)
            .where(
                InsuranceClaimSupport.organization_id == org_id,
                InsuranceClaimSupport.employee_id == user.id,
            )
            .order_by(InsuranceClaimSupport.id.desc())
            .limit(40)
        ).all()
        # Employees see sensitive fields only for their own policies.
        return {
            "policies": [
                serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))
                for policy in rows
            ],
            "claim_support": [serialize_claim_support(db, item) for item in support],
            "alerts": [
                {
                    "policy_id": policy.id,
                    "policy_name": policy.policy_name,
                    "display_status": display_status(policy),
                    "expiry_date": iso(policy.expiry_date),
                    "message": (
                        f"{policy.policy_name} expired on {as_utc(policy.expiry_date).date().isoformat()}."
                        if display_status(policy) == "Expired"
                        else f"{policy.policy_name} renews by {as_utc(policy.expiry_date).date().isoformat()}."
                    ),
                }
                for policy in rows
                if display_status(policy) in {"Expiring Soon", "Expired"}
            ],
        }
    if user.role in {"org_admin", "finance"}:
        rows = policies_for_org(db, org_id)
        support = db.scalars(
            select(InsuranceClaimSupport)
            .where(InsuranceClaimSupport.organization_id == org_id)
            .order_by(InsuranceClaimSupport.id.desc())
            .limit(80)
        ).all()
        return {
            "policies": [
                serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))
                for policy in rows
            ],
            "claim_support": [serialize_claim_support(db, item) for item in support],
            "alerts": [
                {
                    "policy_id": policy.id,
                    "policy_name": policy.policy_name,
                    "employee_name": names.get(policy.employee_id, "—"),
                    "display_status": display_status(policy),
                    "expiry_date": iso(policy.expiry_date),
                }
                for policy in rows
                if display_status(policy) in {"Expiring Soon", "Expired"}
            ],
        }
    return {"policies": [], "claim_support": [], "alerts": []}
