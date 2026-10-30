"""REST API for employee insurance assignment, documents, and claim support."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_org, require_roles
from app.insurance import (
    ALLOWED_UPLOAD_EXTENSIONS,
    ALLOWED_UPLOAD_TYPES,
    MAX_UPLOAD_BYTES,
    as_utc,
    document_path,
    employee_name_map,
    policies_for_employee,
    policies_for_org,
    serialize_claim_support,
    serialize_document,
    serialize_policy,
    storage_dir,
)
from app.models import (
    AuditEvent,
    InsuranceClaimSupport,
    InsuranceDocument,
    InsurancePolicy,
    User,
)
from app.schemas import (
    ClaimSupportDecision,
    ClaimSupportInput,
    InsurancePolicyInput,
    InsurancePolicyUpdate,
)

router = APIRouter(prefix="/api/insurance", tags=["insurance"])


def _audit(db: Session, user: User, action: str, obj_type: str, obj_id: str, details: dict) -> None:
    # Never put policy numbers or nominee PII into audit payloads.
    safe = {key: value for key, value in details.items() if key not in {
        "policy_number", "nominee_name", "nominee_relation", "nominee_contact",
    }}
    db.add(
        AuditEvent(
            organization_id=user.organization_id,
            actor_id=user.id,
            action=action,
            object_type=obj_type,
            object_id=obj_id,
            details=safe,
        )
    )


def _validate_claims_url(url: str) -> str:
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=422, detail="Claims link must be an http(s) URL.")
    return url.strip()


def _load_policy(db: Session, policy_id: int, org_id: int) -> InsurancePolicy:
    policy = db.scalar(
        select(InsurancePolicy).where(
            InsurancePolicy.id == policy_id,
            InsurancePolicy.organization_id == org_id,
        )
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Insurance policy was not found.")
    return policy


def _assert_policy_access(user: User, policy: InsurancePolicy) -> None:
    if user.role in {"org_admin", "finance"}:
        return
    if user.role == "employee" and policy.employee_id == user.id:
        return
    raise HTTPException(status_code=403, detail="You cannot access another employee's insurance policy.")


def _employee_in_org(db: Session, org_id: int, employee_id: int) -> User:
    employee = db.scalar(
        select(User).where(
            User.id == employee_id,
            User.organization_id == org_id,
            User.role == "employee",
            User.is_active.is_(True),
        )
    )
    if employee is None:
        raise HTTPException(status_code=404, detail="Active employee was not found in this organization.")
    return employee


@router.get("/policies")
def list_policies(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance", "employee")),
):
    org_id = require_org(user)
    names = employee_name_map(db, org_id)
    if user.role == "employee":
        rows = policies_for_employee(db, org_id, user.id)
        return [
            serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))
            for policy in rows
        ]
    rows = policies_for_org(db, org_id)
    return [
        serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))
        for policy in rows
    ]


@router.get("/policies/{policy_id}")
def get_policy(
    policy_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance", "employee")),
):
    org_id = require_org(user)
    policy = _load_policy(db, policy_id, org_id)
    _assert_policy_access(user, policy)
    names = employee_name_map(db, org_id)
    return serialize_policy(
        db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id)
    )


@router.post("/policies")
def assign_policy(
    data: InsurancePolicyInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = require_org(user)
    _employee_in_org(db, org_id, data.employee_id)
    start = as_utc(data.start_date)
    expiry = as_utc(data.expiry_date)
    if expiry <= start:
        raise HTTPException(status_code=422, detail="Expiry date must be after the start date.")
    existing = db.scalar(
        select(InsurancePolicy).where(
            InsurancePolicy.organization_id == org_id,
            InsurancePolicy.policy_number == data.policy_number.strip(),
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="A policy with this number already exists in the organization.")
    policy = InsurancePolicy(
        organization_id=org_id,
        employee_id=data.employee_id,
        insurance_type=data.insurance_type,
        insurer=data.insurer.strip(),
        policy_name=data.policy_name.strip(),
        policy_number=data.policy_number.strip(),
        coverage_amount=data.coverage_amount,
        premium=data.premium,
        start_date=start,
        expiry_date=expiry,
        status=data.status,
        nominee_name=(data.nominee_name or "").strip() or None,
        nominee_relation=(data.nominee_relation or "").strip() or None,
        nominee_contact=(data.nominee_contact or "").strip() or None,
        insurer_contact=data.insurer_contact.strip(),
        claims_url=_validate_claims_url(data.claims_url),
        claims_instructions=data.claims_instructions.strip(),
        renewal_reminder_days=data.renewal_reminder_days,
        simulated=True,
        updated_at=datetime.now(timezone.utc),
    )
    db.add(policy)
    db.flush()
    _audit(db, user, "insurance.assigned", "insurance_policy", str(policy.id), {
        "employee_id": data.employee_id,
        "insurance_type": data.insurance_type,
        "policy_name": policy.policy_name,
        "simulated": True,
    })
    db.commit()
    names = employee_name_map(db, org_id)
    return serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))


@router.patch("/policies/{policy_id}")
def update_policy(
    policy_id: int,
    data: InsurancePolicyUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = require_org(user)
    policy = _load_policy(db, policy_id, org_id)
    payload = data.model_dump(exclude_unset=True)
    if not payload:
        raise HTTPException(status_code=422, detail="No policy fields were provided to update.")
    if "claims_url" in payload and payload["claims_url"] is not None:
        payload["claims_url"] = _validate_claims_url(payload["claims_url"])
    if "policy_number" in payload and payload["policy_number"]:
        clash = db.scalar(
            select(InsurancePolicy).where(
                InsurancePolicy.organization_id == org_id,
                InsurancePolicy.policy_number == payload["policy_number"].strip(),
                InsurancePolicy.id != policy.id,
            )
        )
        if clash is not None:
            raise HTTPException(status_code=409, detail="Another policy already uses this policy number.")
        payload["policy_number"] = payload["policy_number"].strip()
    for key in ("insurer", "policy_name", "insurer_contact", "claims_instructions"):
        if key in payload and isinstance(payload[key], str):
            payload[key] = payload[key].strip()
    for key in ("nominee_name", "nominee_relation", "nominee_contact"):
        if key in payload and isinstance(payload[key], str):
            payload[key] = payload[key].strip() or None
    if "start_date" in payload and payload["start_date"] is not None:
        payload["start_date"] = as_utc(payload["start_date"])
    if "expiry_date" in payload and payload["expiry_date"] is not None:
        payload["expiry_date"] = as_utc(payload["expiry_date"])
    start = payload.get("start_date", policy.start_date)
    expiry = payload.get("expiry_date", policy.expiry_date)
    if as_utc(expiry) <= as_utc(start):
        raise HTTPException(status_code=422, detail="Expiry date must be after the start date.")
    changed = sorted(payload.keys())
    for key, value in payload.items():
        setattr(policy, key, value)
    policy.updated_at = datetime.now(timezone.utc)
    _audit(db, user, "insurance.updated", "insurance_policy", str(policy.id), {
        "changed_fields": changed,
        "simulated": True,
    })
    db.commit()
    names = employee_name_map(db, org_id)
    return serialize_policy(db, policy, include_sensitive=True, employee_name=names.get(policy.employee_id))


async def _save_upload(
    db: Session,
    *,
    user: User,
    org_id: int,
    policy: InsurancePolicy,
    upload: UploadFile,
    kind: str,
    claim_support_id: int | None = None,
) -> InsuranceDocument:
    filename = Path(upload.filename or "document").name
    extension = Path(filename).suffix.lower()
    content_type = (upload.content_type or "").lower()
    if extension not in ALLOWED_UPLOAD_EXTENSIONS:
        raise HTTPException(status_code=422, detail="Only PDF, PNG, or JPEG documents are allowed.")
    if content_type and content_type not in ALLOWED_UPLOAD_TYPES:
        raise HTTPException(status_code=422, detail="Upload content type is not allowed.")
    raw = await upload.read()
    if not raw:
        raise HTTPException(status_code=422, detail="Uploaded file is empty.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="File exceeds the 2 MB upload limit.")
    safe_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(filename).stem)[:80] or "document"
    stored = f"{uuid.uuid4().hex}_{safe_stem}{extension}"
    target_dir = storage_dir(org_id, policy.id)
    target = target_dir / stored
    target.write_bytes(raw)
    doc = InsuranceDocument(
        organization_id=org_id,
        policy_id=policy.id,
        claim_support_id=claim_support_id,
        kind=kind,
        original_name=filename[:200],
        stored_name=stored,
        content_type=content_type or "application/octet-stream",
        size_bytes=len(raw),
        uploaded_by_id=user.id,
    )
    db.add(doc)
    db.flush()
    _audit(db, user, "insurance.document_uploaded", "insurance_document", str(doc.id), {
        "policy_id": policy.id,
        "kind": kind,
        "size_bytes": len(raw),
        "extension": extension,
    })
    return doc


@router.post("/policies/{policy_id}/documents")
async def upload_policy_document(
    policy_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = require_org(user)
    policy = _load_policy(db, policy_id, org_id)
    doc = await _save_upload(db, user=user, org_id=org_id, policy=policy, upload=file, kind="policy_document")
    db.commit()
    return serialize_document(doc)


@router.get("/policies/{policy_id}/documents/{document_id}")
def download_document(
    policy_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance", "employee")),
):
    org_id = require_org(user)
    policy = _load_policy(db, policy_id, org_id)
    _assert_policy_access(user, policy)
    doc = db.scalar(
        select(InsuranceDocument).where(
            InsuranceDocument.id == document_id,
            InsuranceDocument.policy_id == policy.id,
            InsuranceDocument.organization_id == org_id,
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document was not found.")
    path = document_path(doc)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Document file is missing from storage.")
    _audit(db, user, "insurance.document_downloaded", "insurance_document", str(doc.id), {
        "policy_id": policy.id,
    })
    db.commit()
    return FileResponse(
        path,
        media_type=doc.content_type,
        filename=doc.original_name,
        content_disposition_type="attachment",
    )


@router.get("/claim-support")
def list_claim_support(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance", "employee")),
):
    org_id = require_org(user)
    query = select(InsuranceClaimSupport).where(InsuranceClaimSupport.organization_id == org_id)
    if user.role == "employee":
        query = query.where(InsuranceClaimSupport.employee_id == user.id)
    rows = db.scalars(query.order_by(InsuranceClaimSupport.id.desc()).limit(100)).all()
    return [serialize_claim_support(db, item) for item in rows]


@router.post("/claim-support")
def create_claim_support(
    data: ClaimSupportInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("employee")),
):
    """Open an internal claim-support ticket (JSON). Attachments use a separate upload."""
    org_id = require_org(user)
    policy = _load_policy(db, data.policy_id, org_id)
    if policy.employee_id != user.id:
        raise HTTPException(status_code=403, detail="You can only open support on your own policies.")
    item = InsuranceClaimSupport(
        organization_id=org_id,
        employee_id=user.id,
        policy_id=policy.id,
        claim_type=data.claim_type.strip(),
        incident_date=as_utc(data.incident_date),
        description=data.description.strip(),
        status="submitted",
        updated_at=datetime.now(timezone.utc),
    )
    db.add(item)
    db.flush()
    _audit(db, user, "insurance.claim_support_submitted", "insurance_claim_support", str(item.id), {
        "policy_id": policy.id,
        "status": "submitted",
        "internal_only": True,
    })
    db.commit()
    return serialize_claim_support(db, item)


@router.post("/claim-support/{support_id}/attachments")
async def attach_claim_support_file(
    support_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("employee")),
):
    org_id = require_org(user)
    item = db.scalar(
        select(InsuranceClaimSupport).where(
            InsuranceClaimSupport.id == support_id,
            InsuranceClaimSupport.organization_id == org_id,
            InsuranceClaimSupport.employee_id == user.id,
        )
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Claim-support request was not found.")
    policy = _load_policy(db, item.policy_id, org_id)
    doc = await _save_upload(
        db,
        user=user,
        org_id=org_id,
        policy=policy,
        upload=file,
        kind="claim_attachment",
        claim_support_id=item.id,
    )
    db.commit()
    return serialize_document(doc)


@router.patch("/claim-support/{support_id}")
def update_claim_support(
    support_id: int,
    data: ClaimSupportDecision,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = require_org(user)
    item = db.scalar(
        select(InsuranceClaimSupport).where(
            InsuranceClaimSupport.id == support_id,
            InsuranceClaimSupport.organization_id == org_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Claim-support request was not found.")
    item.status = data.status
    if data.admin_notes is not None:
        item.admin_notes = data.admin_notes.strip() or None
    item.updated_at = datetime.now(timezone.utc)
    _audit(db, user, "insurance.claim_support_updated", "insurance_claim_support", str(item.id), {
        "status": data.status,
        "internal_only": True,
        "not_insurer_decision": True,
    })
    db.commit()
    return serialize_claim_support(db, item)
