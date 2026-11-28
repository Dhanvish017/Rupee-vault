"""FastAPI adapter for the new React UI's company-wide screens.

This module only persists ordinary company directory data and maker-checker
payment *requests*. It never creates an order, moves money, touches the e₹
ledger, or changes vendor/escrow/policy behaviour.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select

from app.models import AuditEvent, Organization, User
from app.security import hash_password
from app.ui_common import (
    COMPANY_COLLECTIONS,
    BusinessUser,
    DbSession,
    OrgAdmin,
    OrgFinanceUser,
    audit,
    bad_request,
    delete_record,
    get_record,
    iso_utc,
    limiter,
    list_records,
    not_found,
    org_scope,
    put_record,
    string_id,
)

router = APIRouter()


# --------------------------------------------------------------------------- #
# Request models
# --------------------------------------------------------------------------- #


class RecordBody(BaseModel):
    record: dict[str, Any]


class CompanyImportBody(BaseModel):
    profile: dict[str, Any] | None = None
    budgets: dict[str, int] = Field(default_factory=dict)
    billers: list[dict[str, Any]] = Field(default_factory=list)
    vendors: list[dict[str, Any]] = Field(default_factory=list)
    properties: list[dict[str, Any]] = Field(default_factory=list)
    employees: list[dict[str, Any]] = Field(default_factory=list)
    subscriptions: list[dict[str, Any]] = Field(default_factory=list)
    legacyPayments: list[dict[str, Any]] = Field(default_factory=list)


class EmployeeImportBody(BaseModel):
    employees: list[dict[str, Any]]


class LineModel(BaseModel):
    label: str
    paise: int
    minus: bool = False


class MetaModel(BaseModel):
    label: str
    value: str


class PaymentRequestModel(BaseModel):
    id: str = ""
    serviceId: str
    serviceLabel: str = ""
    payeeName: str = ""
    payeeMark: str = ""
    title: str = ""
    lines: list[LineModel] = Field(default_factory=list)
    totalPaise: int = Field(ge=0)
    rail: str = ""
    meta: list[MetaModel] = Field(default_factory=list)
    approvalRequired: bool = False
    ref: str

    @field_validator("ref")
    @classmethod
    def ref_required(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("ref is required")
        return value.strip()


class ApprovalRulesModel(BaseModel):
    thresholdPaise: int = Field(default=10_000_000, ge=0)
    alwaysApprovalCategories: list[str] = Field(default_factory=list)
    requiredApprovers: int = Field(default=1, ge=1)


class CompanyUserModel(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8)
    role: Literal["org_admin", "finance", "employee"]

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        value = value.strip().lower()
        if "@" not in value or "." not in value.split("@")[-1]:
            raise ValueError("A valid email address is required")
        return value


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

DEFAULT_APPROVAL_RULES: dict[str, Any] = {
    "thresholdPaise": 10_000_000,
    "alwaysApprovalCategories": ["salary", "security agency"],
    "requiredApprovers": 1,
}


def _approval_rules(db, org_id: int) -> dict[str, Any]:
    saved = get_record(db, org_id, "approval_rules", "default")
    return {**DEFAULT_APPROVAL_RULES, **(saved or {})}


def _subscription(db, org: Organization) -> dict[str, Any] | None:
    record = get_record(db, org.id, "subscriptions", string_id(org.id))
    if record:
        return {
            "id": record["id"],
            "plan_name": record.get("planName") or record.get("name") or org.plan,
            "plan_code": record.get("planCode") or org.plan,
            "max_users": record.get("maxUsers"),
            "max_transaction_limit_paise": record.get("maxTransactionLimitPaise"),
            "features_json": record.get("featuresJson"),
            "billing_cycle": record.get("billingCycle", "monthly"),
            "start_date": record.get("startDate") or iso_utc(org.created_at),
            "expiry_date": record.get("expiryDate") or "",
            "status": record.get("status", "active"),
            "auto_renew": int(bool(record.get("autoRenew"))),
        }
    return {
        "id": string_id(org.id),
        "plan_name": org.plan,
        "plan_code": org.plan,
        "billing_cycle": "monthly",
        "start_date": iso_utc(org.created_at) or "",
        "expiry_date": "",
        "status": "active" if org.status == "active" else org.status,
        "auto_renew": 0,
    }


def _organization_dict(db, org: Organization) -> dict[str, Any]:
    details = get_record(db, org.id, "org_profile", "profile") or {}
    return {
        "id": string_id(org.id),
        "name": org.name,
        "status": org.status,
        "cin": org.cin_number or "",
        "gstin": org.gst_number or "",
        "created_at": iso_utc(org.created_at) or "",
        **{
            key: details.get(key)
            for key in (
                "company_type",
                "industry",
                "address",
                "city",
                "state",
                "pin_code",
                "country",
                "rep_name",
                "rep_designation",
                "rep_email",
                "rep_phone",
            )
        },
    }


def _payment_record(record: dict[str, Any]) -> dict[str, Any]:
    fields = (
        "serviceId",
        "serviceLabel",
        "payeeName",
        "payeeMark",
        "title",
        "lines",
        "totalPaise",
        "rail",
        "meta",
        "approvalRequired",
        "ref",
        "gatewayOrderId",
        "gatewayPaymentId",
        "gatewayMethod",
        "gatewayMode",
        "failReason",
        "legacySource",
    )
    result = {
        "id": string_id(record.get("id") or record.get("ref")),
        "idemKey": record.get("idemKey") or record.get("ref", ""),
        "methodId": "razorpay",
        "status": record.get("status", "waiting_approval"),
        "approvalNeeded": bool(record.get("approvalNeeded")),
        "createdAt": record.get("createdAt") or iso_utc(datetime.now(timezone.utc)),
        "updatedAt": record.get("updatedAt") or record.get("createdAt") or iso_utc(datetime.now(timezone.utc)),
        "txnId": record.get("txnId", ""),
    }
    for key in fields:
        if key in record:
            result[key] = record[key]
    return result


# --------------------------------------------------------------------------- #
# Company data snapshot / persistence
# --------------------------------------------------------------------------- #


@router.get("/api/company/data")
@limiter.limit("60/minute")
def company_snapshot(request: Request, db: DbSession, user: BusinessUser):
    """Full localStorage replacement snapshot for all non-vendor company users."""
    org_id = org_scope(user)
    org = db.get(Organization, org_id)
    if org is None:
        raise not_found("Organization not found.")
    profile = get_record(db, org_id, "profile", "profile")
    budgets = get_record(db, org_id, "budgets", "default") or {}
    return {
        "companyName": org.name,
        "profile": profile,
        # Company budgets are UI-owned integer paise, never backend rupee Decimals.
        "budgets": {key: value for key, value in budgets.items() if key != "id"},
        "billers": list_records(db, org_id, "billers"),
        "vendors": list_records(db, org_id, "vendors"),
        "properties": list_records(db, org_id, "properties"),
        "employees": list_records(db, org_id, "employees"),
        "subscriptions": list_records(db, org_id, "subscriptions"),
        "payments": [_payment_record(item) for item in list_records(db, org_id, "payment_requests")],
    }


@router.put("/api/company/data/{collection}/{record_id}")
@limiter.limit("60/minute")
def save_company_record(
    request: Request,
    collection: str,
    record_id: str,
    body: RecordBody,
    db: DbSession,
    user: OrgFinanceUser,
):
    if collection not in COMPANY_COLLECTIONS:
        raise bad_request("Unknown company collection.")
    org_id = org_scope(user)
    record = put_record(db, org_id, collection, record_id, body.record)
    audit(db, user, "company.record_saved", collection, record_id, {"id": record_id})
    db.commit()
    return {"record": record}


@router.delete("/api/company/data/{collection}/{record_id}")
@limiter.limit("60/minute")
def remove_company_record(
    request: Request,
    collection: str,
    record_id: str,
    db: DbSession,
    user: OrgFinanceUser,
):
    if collection not in COMPANY_COLLECTIONS:
        raise bad_request("Unknown company collection.")
    org_id = org_scope(user)
    if not delete_record(db, org_id, collection, record_id):
        raise not_found()
    audit(db, user, "company.record_deleted", collection, record_id, {"id": record_id})
    db.commit()
    return {"ok": True}


@router.post("/api/company/data/import")
@limiter.limit("60/minute")
def import_company_data(request: Request, body: CompanyImportBody, db: DbSession, user: OrgFinanceUser):
    """One-time migration of browser-local demo data into the authenticated database."""
    org_id = org_scope(user)
    inserted: dict[str, int] = {}
    groups: dict[str, list[dict[str, Any]]] = {
        "billers": body.billers,
        "vendors": body.vendors,
        "properties": body.properties,
        "employees": body.employees,
        "subscriptions": body.subscriptions,
    }
    for collection, records in groups.items():
        count = 0
        for record in records:
            record_id = string_id(record.get("id")) or uuid.uuid4().hex[:12]
            put_record(db, org_id, collection, record_id, record)
            count += 1
        inserted[collection] = count
    if body.profile:
        put_record(db, org_id, "profile", "profile", body.profile)
        inserted["profile"] = 1
    if body.budgets:
        put_record(db, org_id, "budgets", "default", body.budgets)
        inserted["budgets"] = len(body.budgets)
    payments = 0
    for record in body.legacyPayments:
        record_id = string_id(record.get("id")) or uuid.uuid4().hex[:12]
        put_record(db, org_id, "payment_requests", record_id, record)
        payments += 1
    audit(
        db,
        user,
        "company.data_imported",
        "company_data",
        org_id,
        {"inserted": inserted, "payments": payments},
    )
    db.commit()
    return {"insertedCounts": inserted, "legacyPaymentsImported": payments}


@router.post("/api/company/data/employees/import")
@limiter.limit("60/minute")
def import_company_employees(
    request: Request,
    body: EmployeeImportBody,
    db: DbSession,
    user: OrgFinanceUser,
):
    org_id = org_scope(user)
    count = 0
    for record in body.employees:
        record_id = string_id(record.get("id")) or uuid.uuid4().hex[:12]
        put_record(db, org_id, "employees", record_id, record)
        count += 1
    audit(db, user, "company.employees_imported", "employees", org_id, {"count": count})
    db.commit()
    return {"insertedCount": count}


# --------------------------------------------------------------------------- #
# Approval rules, org aggregate, users
# --------------------------------------------------------------------------- #


@router.get("/api/company/approval-rules")
@limiter.limit("60/minute")
def read_approval_rules(request: Request, db: DbSession, user: BusinessUser):
    return _approval_rules(db, org_scope(user))


@router.put("/api/company/approval-rules")
@limiter.limit("60/minute")
def write_approval_rules(
    request: Request,
    rules: ApprovalRulesModel,
    db: DbSession,
    user: OrgFinanceUser,
):
    org_id = org_scope(user)
    payload = rules.model_dump()
    put_record(db, org_id, "approval_rules", "default", payload)
    audit(db, user, "company.approval_rules_updated", "approval_rules", "default", payload)
    db.commit()
    return {"ok": True, "rules": payload}


@router.get("/api/company/my-organization")
@limiter.limit("60/minute")
def my_organization(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    org = db.get(Organization, org_id)
    if org is None:
        raise not_found("Organization not found.")
    members = db.scalars(select(User).where(User.organization_id == org_id).order_by(User.id)).all()
    payments = list_records(db, org_id, "payment_requests")
    audits = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.organization_id == org_id)
        .order_by(AuditEvent.id.desc())
        .limit(50)
    ).all()
    actor_cache: dict[int, str | None] = {}
    audit_rows = []
    for item in audits:
        if item.actor_id is not None and item.actor_id not in actor_cache:
            actor = db.get(User, item.actor_id)
            actor_cache[item.actor_id] = actor.email if actor else None
        audit_rows.append(
            {
                "created_at": iso_utc(item.created_at) or "",
                "actor_email": actor_cache.get(item.actor_id) if item.actor_id is not None else None,
                "action": item.action,
                "entity_type": item.object_type,
                "entity_id": string_id(item.object_id),
                "ip": None,
                "user_agent": None,
                "before_json": None,
                "after_json": None,
            }
        )
    return {
        "organization": _organization_dict(db, org),
        "subscription": _subscription(db, org),
        "users": [
            {
                "id": string_id(member.id),
                "email": member.email,
                "role": member.role,
                "created_at": iso_utc(member.created_at) or "",
                "email_verified_at": None,
            }
            for member in members
        ],
        "approvalRules": _approval_rules(db, org_id),
        "stats": {
            "totalPayments": len(payments),
            "totalAmountPaise": sum(int(item.get("totalPaise") or 0) for item in payments),
            "pendingApprovals": sum(1 for item in payments if item.get("status") == "waiting_approval"),
            "totalUsers": len(members),
        },
        "audits": audit_rows,
    }


@router.get("/api/company/users")
@limiter.limit("60/minute")
def company_users(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    members = db.scalars(select(User).where(User.organization_id == org_id).order_by(User.id)).all()
    return {
        "users": [
            {
                "id": string_id(member.id),
                "email": member.email,
                "role": member.role,
                "created_at": iso_utc(member.created_at) or "",
                "email_verified_at": None,
            }
            for member in members
        ]
    }


@router.post("/api/company/users")
@limiter.limit("60/minute")
def create_company_user(
    request: Request,
    body: CompanyUserModel,
    db: DbSession,
    user: OrgAdmin,
):
    org_id = org_scope(user)
    existing = db.scalar(select(User).where(func.lower(User.email) == body.email))
    if existing is not None:
        raise bad_request("A user with this email already exists.")
    member = User(
        email=body.email,
        full_name=body.email.split("@")[0].replace(".", " ").title(),
        password_hash=hash_password(body.password),
        role=body.role,
        organization_id=org_id,
    )
    db.add(member)
    audit(db, user, "company.user_created", "users", member.id, {"email": body.email, "role": body.role})
    db.commit()
    return {"user": {"id": string_id(member.id), "email": member.email, "role": member.role}}


# --------------------------------------------------------------------------- #
# Maker-checker payment requests (records only — never money movement)
# --------------------------------------------------------------------------- #


@router.post("/api/payments/requests")
@limiter.limit("60/minute")
def create_payment_request(
    request: Request,
    body: PaymentRequestModel,
    db: DbSession,
    user: OrgFinanceUser,
):
    org_id = org_scope(user)
    existing = list_records(db, org_id, "payment_requests")
    duplicate = any(item.get("ref") == body.ref for item in existing)
    if duplicate:
        record = next(item for item in existing if item.get("ref") == body.ref)
        return {"record": _payment_record(record), "duplicate": True}

    rules = _approval_rules(db, org_id)
    needed = body.approvalRequired or body.totalPaise >= int(rules["thresholdPaise"]) or any(
        category.lower() in body.rail.lower() or category.lower() in body.title.lower()
        for category in rules.get("alwaysApprovalCategories", [])
    )
    record_id = string_id(body.id) or uuid.uuid4().hex[:12]
    now = iso_utc(datetime.now(timezone.utc))
    payload = {
        **body.model_dump(),
        "id": record_id,
        "idemKey": body.ref,
        "status": "waiting_approval" if needed else "approved",
        "approvalNeeded": needed,
        "createdAt": now,
        "updatedAt": now,
        "txnId": "",
    }
    saved = put_record(db, org_id, "payment_requests", record_id, payload)
    audit(db, user, "company.payment_request_created", "payment_requests", record_id, {"ref": body.ref})
    db.commit()
    return {"record": _payment_record(saved), "duplicate": False}


@router.get("/api/payments/requests")
@limiter.limit("60/minute")
def list_payment_requests(
    request: Request,
    db: DbSession,
    user: BusinessUser,
    status: str = Query(default="waiting_approval"),
):
    org_id = org_scope(user)
    records = list_records(db, org_id, "payment_requests")
    if status and status != "all":
        records = [item for item in records if item.get("status") == status]
    return {"records": [_payment_record(item) for item in records]}


def _decide_payment_request(
    request: Request,
    record_id: str,
    decision: str,
    db: DbSession,
    user: OrgAdmin,
):
    org_id = org_scope(user)
    record = get_record(db, org_id, "payment_requests", record_id)
    if record is None:
        raise not_found("Payment request not found.")
    if record.get("status") != "waiting_approval":
        raise bad_request("This payment request has already been decided.")
    record["status"] = "approved" if decision == "approve" else "rejected"
    record["updatedAt"] = iso_utc(datetime.now(timezone.utc))
    saved = put_record(db, org_id, "payment_requests", record_id, record)
    audit(db, user, f"company.payment_request_{decision}", "payment_requests", record_id, {"ref": record.get("ref")})
    db.commit()
    return {"record": _payment_record(saved)}


@router.post("/api/payments/requests/{record_id}/approve")
@limiter.limit("60/minute")
def approve_payment_request(request: Request, record_id: str, db: DbSession, user: OrgAdmin):
    return _decide_payment_request(request, record_id, "approve", db, user)


@router.post("/api/payments/requests/{record_id}/reject")
@limiter.limit("60/minute")
def reject_payment_request(request: Request, record_id: str, db: DbSession, user: OrgAdmin):
    return _decide_payment_request(request, record_id, "reject", db, user)
