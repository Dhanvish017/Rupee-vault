"""Additive FastAPI adapter router for the new React Organization Admin UI.

The routes in this module are organisation-scoped views over existing ERP data
plus a few generic ``NewUiRecord`` collections. They deliberately do not touch
the vendor portal, the policy engine, escrow, the immutable ledger internals,
or any existing endpoint. Money is stored as rupee ``Decimal`` in the ERP and
is converted to integer paise only at this UI boundary.
"""

from __future__ import annotations

import json
import re
import secrets
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.finance_services import resolve_service
from app.models import (
    AuditEvent,
    FinanceService,
    LedgerTransaction,
    MccCategory,
    Merchant,
    NewUiRecord,
    Organization,
    Policy,
    Token,
    User,
    utcnow,
)
from app.security import hash_password
from app.ui_common import (
    BusinessUser,
    DbSession,
    OrgAdmin,
    OrgFinanceUser,
    audit,
    bad_request,
    get_record,
    iso_utc,
    limiter,
    list_records,
    not_found,
    numeric_id,
    org_scope,
    put_record,
    string_id,
    to_paise,
)

router = APIRouter()

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"

CREDIT_KINDS = frozenset({"issuance", "refund", "expiry_return", "topup", "credit"})
DEBIT_KINDS = frozenset(
    {
        "payment",
        "company_payment",
        "escrow_release",
        "payment_exception_settlement",
        "debit",
    }
)
PAISE_FIELDS = (
    "requested_amount_paise",
    "approved_amount_paise",
    "allocated_amount_paise",
    "used_amount_paise",
    "daily_spending_limit_paise",
    "per_tx_limit_paise",
)

SERVICE_ICONS = {
    "software_subscriptions": "laptop",
    "office_rent": "building",
    "electricity": "electricity",
    "internet_wifi": "wifi",
    "drinking_water": "water",
    "housekeeping": "broom",
    "catering": "catering",
    "office_maintenance": "wrench",
    "security_salary": "security",
    "cloud_azure": "cloud",
    "corporate_budget": "budget",
}


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class FlexibleInput(BaseModel):
    """UI payloads carry optional display fields; keep them for JSON records."""

    model_config = ConfigDict(extra="allow")


class OrgProfileUpdate(FlexibleInput):
    name: str | None = Field(default=None, max_length=160)
    contact_email: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    dual_control_enabled: int | bool | str | None = None
    maker_checker_threshold: int | float | str | None = None


class OrgEmployeeInput(FlexibleInput):
    name: str | None = Field(default=None, max_length=160)
    full_name: str | None = Field(default=None, max_length=160)
    email: str = Field(pattern=EMAIL_PATTERN)
    employee_id: str | None = None
    password: str | None = None
    status: Literal["active", "inactive", "disabled"] = "active"


class OrgEmployeeUpdate(FlexibleInput):
    name: str | None = Field(default=None, max_length=160)
    full_name: str | None = Field(default=None, max_length=160)
    email: str | None = Field(default=None, pattern=EMAIL_PATTERN)
    employee_id: str | None = None
    phone: str | None = None
    department_id: str | None = None
    department_name: str | None = None
    designation: str | None = None
    reporting_manager: str | None = None
    joining_date: str | None = None
    employment_type: str | None = None
    dob: str | None = None
    gender: str | None = None
    address: str | None = None
    status: Literal["active", "inactive", "disabled"] | None = None


class OrgEmployeeStatusUpdate(BaseModel):
    status: Literal["active", "inactive", "disabled"]


class OrgFinanceUserInput(FlexibleInput):
    name: str | None = Field(default=None, max_length=160)
    full_name: str | None = Field(default=None, max_length=160)
    email: str = Field(pattern=EMAIL_PATTERN)
    employee_id: str | None = None
    phone: str | None = None
    department: str | None = None
    designation: str | None = None
    permissions: list[str] | None = None
    permissions_json: str | None = None
    password: str | None = None
    status: Literal["active", "inactive"] = "active"


class OrgFinanceUserUpdate(FlexibleInput):
    name: str | None = Field(default=None, max_length=160)
    full_name: str | None = Field(default=None, max_length=160)
    email: str | None = Field(default=None, pattern=EMAIL_PATTERN)
    employee_id: str | None = None
    phone: str | None = None
    department: str | None = None
    designation: str | None = None
    permissions: list[str] | None = None
    permissions_json: str | None = None
    status: Literal["active", "inactive"] | None = None


class OrgDepartmentInput(FlexibleInput):
    name: str = Field(min_length=1, max_length=160)
    code: str | None = Field(default=None, max_length=40)
    description: str | None = None
    budget_paise: int | float | str | None = 0
    status: Literal["active", "inactive"] = "active"


class OrgVendorInput(FlexibleInput):
    name: str = Field(min_length=1, max_length=160)
    vendor_code: str | None = Field(default=None, max_length=80)
    contact_person: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    gstin: str | None = None
    category: str | None = None
    service_description: str | None = None
    account_holder_name: str | None = None
    bank_name: str | None = None
    account_number: str | None = None
    account_number_masked: str | None = None
    ifsc_code: str | None = None
    status: str | None = None
    merchant_codes: list[dict[str, Any]] | None = None


class OrgPolicyInput(FlexibleInput):
    policy_name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    policy_type: str | None = None
    currency: str | None = None
    requested_amount_paise: int | float | str | None = 0
    approved_amount_paise: int | float | str | None = 0
    allocated_amount_paise: int | float | str | None = 0
    used_amount_paise: int | float | str | None = 0
    validity_option: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    expiry_date: str | None = None
    daily_spending_limit_paise: int | float | str | None = 0
    per_tx_limit_paise: int | float | str | None = 0
    employees: list[dict[str, Any]] | None = None
    employee_ids: list[str] | None = None
    merchants: list[dict[str, Any]] | None = None
    merchant_codes: list[str] | None = None
    is_draft: bool = False


class PolicyApproveInput(BaseModel):
    comments: str | None = None


class PolicyRejectInput(BaseModel):
    rejection_reason: str = Field(min_length=1, max_length=1000)


class ServiceUpdateEntry(BaseModel):
    service_key: str = Field(min_length=1, max_length=80)
    enabled: bool
    name: str | None = Field(default=None, max_length=150)


class ServicesUpdateInput(BaseModel):
    services: list[ServiceUpdateEntry] = Field(min_length=1)


class RenewalRequestInput(FlexibleInput):
    requested_plan: str | None = None
    requestedPlan: str | None = None
    plan_name: str | None = None
    duration_months: int | None = None
    durationMonths: int | None = None
    notes: str | None = None


class SupportTicketInput(FlexibleInput):
    subject: str = Field(min_length=1, max_length=200)
    category: str | None = None
    message: str = Field(min_length=1)
    priority: str | None = None


# ---------------------------------------------------------------------------
# Small serialisation / lookup helpers
# ---------------------------------------------------------------------------


def _paise(value: Any, default: int = 0) -> int:
    """Read an integer-paise value supplied by the UI (never multiply it)."""
    if value is None or value == "":
        return default
    try:
        return int(Decimal(str(value)))
    except Exception:
        return default


def _short_id() -> str:
    return uuid.uuid4().hex[:12]


def _now_iso() -> str:
    return iso_utc(utcnow()) or ""


def _record_or_404(db: Session, org_id: int, collection: str, record_id: str) -> dict[str, Any]:
    record = get_record(db, org_id, collection, record_id)
    if record is None:
        raise not_found("Record not found.")
    return record


def _user_email(db: Session, user_id: Any) -> str:
    person = db.get(User, numeric_id(user_id) or -1)
    return person.email if person is not None else ""


def _org_users(db: Session, org_id: int, roles: tuple[str, ...] | None = None) -> dict[int, User]:
    query = select(User).where(User.organization_id == org_id)
    if roles:
        query = query.where(User.role.in_(roles))
    return {row.id: row for row in db.scalars(query).all()}


def _org_tokens(db: Session, org_id: int) -> list[Token]:
    return list(db.scalars(select(Token).where(Token.organization_id == org_id).order_by(Token.id)).all())


def _org_transactions(db: Session, org_id: int) -> list[LedgerTransaction]:
    return list(
        db.scalars(
            select(LedgerTransaction)
            .where(LedgerTransaction.organization_id == org_id)
            .order_by(LedgerTransaction.id)
        ).all()
    )


def _money_summary(db: Session, org_id: int) -> dict[str, int]:
    """Derive UI wallet totals from token balances and settled ledger rows."""
    tokens = _org_tokens(db, org_id)
    transactions = _org_transactions(db, org_id)
    total = sum(to_paise(token.initial_amount) for token in tokens)
    unspent = sum(to_paise(token.remaining) for token in tokens if token.status == "active")
    reserved = sum(
        to_paise(token.remaining)
        for token in tokens
        if token.status not in ("active", "expired", "revoked", "cancelled")
    )
    allocated = max(total - unspent - reserved, 0)
    available = max(total - allocated - reserved, 0)
    expenses = sum(
        to_paise(tx.amount)
        for tx in transactions
        if tx.status == "settled" and tx.kind in DEBIT_KINDS
    )
    return {
        "total_funds_paise": total,
        "available_paise": available,
        "allocated_paise": allocated,
        "reserved_paise": reserved,
        "total_expenses_paise": expenses,
    }


def _wallet_ledger(
    db: Session, org_id: int, transactions: list[LedgerTransaction] | None = None
) -> list[dict[str, Any]]:
    txs = transactions if transactions is not None else _org_transactions(db, org_id)
    emails = _user_email_map(db, org_id)
    balance = 0
    entries: list[dict[str, Any]] = []
    for tx in txs:
        if tx.status == "settled":
            if tx.kind in CREDIT_KINDS:
                balance += to_paise(tx.amount)
            elif tx.kind in DEBIT_KINDS:
                balance -= to_paise(tx.amount)
        entries.append(
            {
                "id": string_id(tx.id),
                "type": tx.kind,
                "amount_paise": to_paise(tx.amount),
                "balance_after_paise": balance,
                "description": tx.reason or tx.kind.replace("_", " ").title(),
                "reference_id": string_id(tx.id),
                "actor_email": emails.get(tx.actor_id, ""),
                "created_at": iso_utc(tx.created_at) or "",
                "status": tx.status,
            }
        )
    entries.reverse()
    return entries


def _user_email_map(db: Session, org_id: int) -> dict[int | None, str]:
    return {user_id: user.email for user_id, user in _org_users(db, org_id).items()}


def _monthly_data(transactions: list[LedgerTransaction]) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    keys = []
    for offset in range(5, -1, -1):
        index = now.month - 1 - offset
        year = now.year + index // 12
        month = index % 12 + 1
        keys.append((year, month))
    totals = {(year, month): {"funds": 0, "expenses": 0} for year, month in keys}
    for tx in transactions:
        created = tx.created_at
        if created is None:
            continue
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        key = (created.year, created.month)
        if key not in totals or tx.status != "settled":
            continue
        if tx.kind in CREDIT_KINDS:
            totals[key]["funds"] += to_paise(tx.amount)
        elif tx.kind in DEBIT_KINDS:
            totals[key]["expenses"] += to_paise(tx.amount)
    result = []
    for year, month in keys:
        label = datetime(year, month, 1).strftime("%b %Y")
        result.append(
            {
                "month": label,
                "funds": totals[(year, month)]["funds"],
                "expenses": totals[(year, month)]["expenses"],
            }
        )
    return result


def _audit_rows(db: Session, org_id: int, limit: int = 20) -> list[AuditEvent]:
    return list(
        db.scalars(
            select(AuditEvent)
            .where(AuditEvent.organization_id == org_id)
            .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
            .limit(limit)
        ).all()
    )


def _serialize_audit(db: Session, event: AuditEvent) -> dict[str, Any]:
    return {
        "id": string_id(event.id),
        "action": event.action,
        "entity_type": event.object_type,
        "entity_id": string_id(event.object_id),
        "actor_email": _user_email(db, event.actor_id),
        "details": event.details or {},
        "created_at": iso_utc(event.created_at) or "",
    }


def _department_records(
    db: Session, org_id: int, employees: list[dict[str, Any]] | None = None
) -> list[dict[str, Any]]:
    records = list_records(db, org_id, "departments")
    people = employees if employees is not None else _employee_records(db, org_id)
    result = []
    for record in records:
        dept_id = string_id(record.get("id"))
        name = str(record.get("name") or "")
        members = [
            person
            for person in people
            if string_id(person.get("department_id")) == dept_id
            or (name and person.get("department_name") == name)
        ]
        budget = _paise(record.get("budget_paise"))
        result.append(
            {
                "id": dept_id,
                "name": name,
                "code": str(record.get("code") or ""),
                "description": str(record.get("description") or ""),
                "budget_paise": budget,
                "status": record.get("status") if record.get("status") in ("active", "inactive") else "active",
                "member_count": len(members),
                "employee_count": len(members),
                "allocated_paise": budget,
                "total_allocated_paise": budget,
                "created_at": str(record.get("created_at") or ""),
            }
        )
    return result


def _employee_records(db: Session, org_id: int) -> list[dict[str, Any]]:
    records = list_records(db, org_id, "org_employees")
    users = _org_users(db, org_id, ("employee", "vendor"))
    tokens_by_owner: dict[int, list[Token]] = {}
    for token in _org_tokens(db, org_id):
        tokens_by_owner.setdefault(token.owner_id, []).append(token)
    result = []
    for record in records:
        user_id = numeric_id(record.get("user_id")) or numeric_id(record.get("id"))
        person = users.get(user_id) if user_id else None
        owned = tokens_by_owner.get(user_id or -1, [])
        allowance = sum(to_paise(token.remaining) for token in owned if token.status == "active")
        spent = sum(
            max(to_paise(token.initial_amount) - to_paise(token.remaining), 0) for token in owned
        )
        status = record.get("status")
        if status not in ("active", "inactive", "disabled"):
            status = "active" if person is None or person.is_active else "inactive"
        result.append(
            {
                "id": string_id(record.get("id")),
                "employee_id": str(record.get("employee_id") or (f"EMP-{user_id}" if user_id else "")),
                "name": str(record.get("name") or record.get("full_name") or (person.full_name if person else "")),
                "email": str(record.get("email") or (person.email if person else "")),
                "phone": str(record.get("phone") or ""),
                "department_id": str(record.get("department_id") or ""),
                "department_name": str(record.get("department_name") or ""),
                "designation": str(record.get("designation") or ""),
                "reporting_manager": str(record.get("reporting_manager") or ""),
                "joining_date": str(record.get("joining_date") or ""),
                "employment_type": str(record.get("employment_type") or ""),
                "dob": str(record.get("dob") or ""),
                "gender": str(record.get("gender") or ""),
                "address": str(record.get("address") or ""),
                "status": status,
                "corporate_allowance_paise": allowance,
                "corporate_spent_paise": spent,
                "created_at": str(record.get("created_at") or ""),
            }
        )
    return result


def _finance_user_records(db: Session, org_id: int) -> list[dict[str, Any]]:
    records = list_records(db, org_id, "org_finance_users")
    users = _org_users(db, org_id, ("finance",))
    result = []
    for record in records:
        user_id = numeric_id(record.get("user_id")) or numeric_id(record.get("id"))
        person = users.get(user_id) if user_id else None
        status = record.get("status")
        if status not in ("active", "inactive"):
            status = "active" if person is None or person.is_active else "inactive"
        result.append(
            {
                "id": string_id(record.get("id")),
                "employee_id": str(record.get("employee_id") or ""),
                "name": str(record.get("name") or record.get("full_name") or (person.full_name if person else "")),
                "email": str(record.get("email") or (person.email if person else "")),
                "phone": str(record.get("phone") or ""),
                "department": str(record.get("department") or ""),
                "designation": str(record.get("designation") or "Finance Executive"),
                "permissions_json": str(record.get("permissions_json") or "[]"),
                "status": status,
                "created_at": str(record.get("created_at") or ""),
            }
        )
    return result


def _merchant_verification(merchant: Merchant) -> str:
    status = (merchant.verification_status or "").upper()
    if "VERIFIED" in status or merchant.company_approval == "APPROVED":
        return "verified"
    if "REJECT" in status or merchant.company_approval == "SUSPENDED":
        return "rejected"
    return "pending"


def _merchant_records(db: Session, org_id: int) -> list[dict[str, Any]]:
    labels = {
        row.code: row.label
        for row in db.scalars(
            select(MccCategory).where((MccCategory.organization_id == org_id) | (MccCategory.organization_id.is_(None)))
        ).all()
    }
    result = []
    for merchant in db.scalars(
        select(Merchant).where(Merchant.organization_id == org_id).order_by(Merchant.id)
    ).all():
        result.append(
            {
                "id": string_id(merchant.id),
                "vendor_id": string_id(merchant.id),
                "vendor_name": merchant.name,
                "merchant_name": merchant.name,
                "merchant_code": merchant.merchant_code,
                "category": merchant.category or "other",
                "merchant_type": labels.get(merchant.mcc, labels.get(merchant.category, "")),
                "address": merchant.address or "",
                "verification_status": _merchant_verification(merchant),
                "created_at": iso_utc(merchant.created_at) or "",
            }
        )
    return result


def _vendor_records(db: Session, org_id: int) -> list[dict[str, Any]]:
    result = []
    for record in list_records(db, org_id, "company_vendors"):
        status = str(record.get("status") or "pending").lower()
        if status not in ("verified", "pending", "rejected", "suspended"):
            status = "pending"
        result.append(
            {
                "id": string_id(record.get("id")),
                "vendor_code": str(record.get("vendor_code") or ""),
                "name": str(record.get("name") or ""),
                "contact_person": str(record.get("contact_person") or ""),
                "email": str(record.get("email") or ""),
                "phone": str(record.get("phone") or ""),
                "address": str(record.get("address") or ""),
                "gstin": str(record.get("gstin") or ""),
                "category": str(record.get("category") or "other"),
                "service_description": str(record.get("service_description") or ""),
                "account_holder_name": str(record.get("account_holder_name") or ""),
                "bank_name": str(record.get("bank_name") or ""),
                "account_number": str(record.get("account_number") or ""),
                "account_number_masked": str(record.get("account_number_masked") or ""),
                "ifsc_code": str(record.get("ifsc_code") or ""),
                "status": status,
                "created_at": str(record.get("created_at") or ""),
            }
        )
    return result


def _policy_records(db: Session, org_id: int) -> list[dict[str, Any]]:
    result = []
    for record in list_records(db, org_id, "org_policies"):
        created_at = str(record.get("created_at") or "")
        status = str(record.get("status") or "pending")
        payload = {**record}
        for field in PAISE_FIELDS:
            payload[field] = _paise(record.get(field))
        for field in ("description", "policy_type", "currency", "validity_option", "start_date", "end_date", "expiry_date"):
            payload[field] = str(record.get(field) or "")
        payload.update(
            {
                "id": string_id(record.get("id")),
                "status": status,
                "created_by": str(record.get("created_by") or ""),
                "submitted_by": str(record.get("submitted_by") or ""),
                "submitted_at": str(record.get("submitted_at") or created_at),
                "reviewed_by": str(record.get("reviewed_by") or ""),
                "reviewed_at": str(record.get("reviewed_at") or ""),
                "rejection_reason": str(record.get("rejection_reason") or ""),
                "finance_comments": str(record.get("finance_comments") or ""),
                "allocation_reference": str(record.get("allocation_reference") or ""),
                "allocation_completed_at": str(record.get("allocation_completed_at") or ""),
                "employee_count": len(record.get("employee_ids") or record.get("employees") or []),
                "merchant_count": len(record.get("merchant_codes") or record.get("merchants") or []),
                "created_at": created_at,
            }
        )
        result.append(payload)
    return result


def _service_items(db: Session, org_id: int) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(FinanceService).where(FinanceService.organization_id == org_id).order_by(FinanceService.id)
    ).all()
    return [
        {
            "id": string_id(row.id),
            "service_key": row.service_key,
            "service_name": row.name,
            "description": row.description or "",
            "icon": SERVICE_ICONS.get(row.service_key, "grid"),
            "enabled": 1 if row.enabled else 0,
        }
        for row in rows
    ]


def _organization(db: Session, org_id: int) -> Organization:
    org = db.get(Organization, org_id)
    if org is None:
        raise not_found("Organization not found.")
    return org


def _subscription_payload(db: Session, org_id: int) -> dict[str, Any]:
    org = _organization(db, org_id)
    profile = get_record(db, org_id, "org_profile", "profile") or {}
    employees = _employee_records(db, org_id)
    departments = list_records(db, org_id, "departments")
    policies = list_records(db, org_id, "org_policies")
    created = org.created_at or utcnow()
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    expires = created.replace(year=created.year + 1)
    plan = str(org.plan or "PoC")
    subscription = {
        "id": string_id(org.id),
        "organization_id": string_id(org.id),
        "plan": plan,
        "plan_name": str(profile.get("plan_name") or plan.title()),
        "tier": str(profile.get("tier") or plan),
        "status": str(org.status or "active"),
        "billing_cycle": str(profile.get("billing_cycle") or "Annual"),
        "expires_at": str(profile.get("expires_at") or iso_utc(expires) or ""),
        "max_users": _paise(profile.get("max_users"), 1000),
        "grace_period_days": _paise(profile.get("grace_period_days"), 15),
        "daily_limit_paise": _paise(profile.get("daily_limit_paise"), 50000000),
    }
    usage = {
        "currentEmployees": len(employees) + 1,
        "maxEmployees": 1000,
        "currentPolicies": len(policies),
        "maxPolicies": 20,
        "currentDepartments": len(departments),
        "maxDepartments": 50,
    }
    days_remaining = max((expires - datetime.now(timezone.utc)).days, 0)
    reminder = {
        "daysRemaining": days_remaining,
        "isExpiringSoon": days_remaining <= 30,
        "message": f"Subscription expires in {days_remaining} day(s).",
    }
    return {"subscription": subscription, "usage": usage, "reminder": reminder}


def _notification_records(db: Session, org_id: int, user_id: int) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(NewUiRecord)
        .where(
            NewUiRecord.organization_id == org_id,
            NewUiRecord.collection == "notifications",
        )
        .order_by(NewUiRecord.id)
    ).all()
    result = []
    for row in rows:
        owner = row.data.get("owner_id")
        if owner not in (None, "", str(user_id)):
            continue
        data = {**row.data, "id": string_id(row.record_id)}
        data["is_read"] = 1 if data.get("is_read") in (1, True, "1") else 0
        data["type"] = str(data.get("type") or "info")
        data["title"] = str(data.get("title") or "Notification")
        data["message"] = str(data.get("message") or "")
        data["link"] = str(data.get("link") or "")
        data["created_at"] = str(data.get("created_at") or iso_utc(row.created_at) or "")
        result.append(data)
    result.sort(key=lambda row: row["created_at"], reverse=True)
    return result


def _seed_notifications(db: Session, org_id: int, user: User) -> None:
    already = db.scalar(
        select(func.count(NewUiRecord.id)).where(
            NewUiRecord.organization_id == org_id,
            NewUiRecord.collection == "notifications",
        )
    )
    if already:
        return
    money = _money_summary(db, org_id)
    pending = sum(1 for policy in _policy_records(db, org_id) if policy["status"].lower().startswith("pending"))
    available = money["available_paise"] // 100
    seeds = [
        {
            "type": "wallet",
            "title": "Company wallet balance",
            "message": (
                f"Available corporate balance is ₹{available:,.0f}. Review the treasury before approving new allocations."
            ),
            "link": "/organization/wallet",
            "is_read": 0,
            "created_at": _now_iso(),
        },
        {
            "type": "approval",
            "title": "Policies awaiting Finance approval",
            "message": (
                f"{pending} corporate budget policy/policies are pending review."
                if pending
                else "No corporate budget policies are pending review right now."
            ),
            "link": "/organization/corporate_budget",
            "is_read": 0,
            "created_at": _now_iso(),
        },
    ]
    for seed in seeds:
        put_record(db, org_id, "notifications", _short_id(), seed)
    audit(db, user, "org.notifications_seeded", "notification", "seed", {"count": len(seeds)})
    db.commit()


def _support_tickets(db: Session, org_id: int) -> list[dict[str, Any]]:
    result = []
    for record in list_records(db, org_id, "support_tickets"):
        result.append(
            {
                "id": string_id(record.get("id")),
                "ticket_number": str(record.get("ticket_number") or ""),
                "subject": str(record.get("subject") or ""),
                "category": str(record.get("category") or ""),
                "message": str(record.get("message") or ""),
                "status": str(record.get("status") or "open"),
                "priority": str(record.get("priority") or "normal"),
                "user_email": str(record.get("user_email") or ""),
                "created_at": str(record.get("created_at") or ""),
            }
        )
    return result


def _scan_attempts(db: Session, org_id: int) -> list[dict[str, Any]]:
    merchants = {row.merchant_code: row for row in db.scalars(select(Merchant).where(Merchant.organization_id == org_id)).all()}
    users = _org_users(db, org_id)
    attempts: dict[str, dict[str, Any]] = {}
    for tx in _org_transactions(db, org_id):
        if tx.kind not in ("payment_attempt", "payment", "payment_exception_settlement"):
            continue
        code = ""
        if tx.to_account.startswith("merchant:"):
            code = tx.to_account.split(":", 1)[1]
        merchant = merchants.get(code)
        actor = users.get(tx.actor_id)
        status = "APPROVED" if tx.kind != "payment_attempt" else tx.status.upper()
        attempts[string_id(tx.id)] = {
            "id": string_id(tx.id),
            "employee_name": actor.full_name if actor else "",
            "merchant_name": merchant.name if merchant else code,
            "merchant_code": code,
            "category": merchant.category if merchant else "",
            "amount_paise": to_paise(tx.amount),
            "scan_status": status,
            "rejection_reason": tx.reason or "",
            "payment_status": status,
            "scanned_at": iso_utc(tx.created_at) or "",
        }
    for event in db.scalars(
        select(AuditEvent).where(
            AuditEvent.organization_id == org_id,
            AuditEvent.action == "payment.evaluated",
        ).order_by(AuditEvent.created_at.desc())
    ).all():
        key = f"audit-{event.id}"
        details = event.details or {}
        actor = users.get(event.actor_id)
        attempts[key] = {
            "id": key,
            "employee_name": actor.full_name if actor else "",
            "merchant_name": str(details.get("merchant") or details.get("merchant_name") or ""),
            "merchant_code": str(details.get("merchant") or details.get("merchant_code") or ""),
            "category": str(details.get("category") or ""),
            "amount_paise": _paise(details.get("amount_paise")),
            "scan_status": "APPROVED" if details.get("approved") else "REJECTED",
            "rejection_reason": str(details.get("reason") or details.get("code") or ""),
            "payment_status": str(details.get("code") or "EVALUATED"),
            "scanned_at": iso_utc(event.created_at) or "",
        }
    return sorted(attempts.values(), key=lambda row: row["scanned_at"], reverse=True)


def _treasury_returns(db: Session, org_id: int) -> list[dict[str, Any]]:
    tokens = {token.id: token for token in _org_tokens(db, org_id)}
    policies = {
        row.id: row.name
        for row in db.scalars(select(Policy).where(Policy.organization_id == org_id)).all()
    }
    users = _org_users(db, org_id)
    result = []
    for tx in _org_transactions(db, org_id):
        if tx.kind not in ("expiry_return", "refund"):
            continue
        token = tokens.get(tx.token_id)
        payload = tx.payload or {}
        original = (
            to_paise(payload.get("token_initial_amount"))
            or (to_paise(token.initial_amount) if token else 0)
        )
        returned = to_paise(tx.amount)
        policy_id = numeric_id(payload.get("token_policy_id")) or (token.policy_id if token else None)
        owner_id = numeric_id(payload.get("token_owner_id")) or (token.owner_id if token else None)
        actor = users.get(owner_id)
        result.append(
            {
                "id": string_id(tx.id),
                "policy_name": policies.get(policy_id or -1, ""),
                "employee_name": actor.full_name if actor else "",
                "original_allocated_paise": original,
                "total_spent_paise": max(original - returned, 0),
                "unused_returned_paise": returned,
                "return_reference": string_id(tx.id),
                "return_status": tx.status.upper(),
                "processed_at": iso_utc(tx.created_at) or "",
            }
        )
    result.sort(key=lambda row: row["processed_at"], reverse=True)
    return result


def _employee_spending(db: Session, org_id: int) -> list[dict[str, Any]]:
    users = _org_users(db, org_id)
    totals: dict[int, dict[str, Any]] = {}
    for tx in _org_transactions(db, org_id):
        if tx.status != "settled" or tx.kind not in DEBIT_KINDS:
            continue
        actor_id = tx.actor_id
        if actor_id is None and tx.token_id is not None:
            token = db.get(Token, tx.token_id)
            actor_id = token.owner_id if token else None
        key = actor_id or -1
        entry = totals.setdefault(
            key,
            {
                "employee_id": string_id(actor_id),
                "employee_name": users[actor_id].full_name if actor_id in users else "Company",
                "amount_paise": 0,
                "total_spent_paise": 0,
                "transaction_count": 0,
            },
        )
        entry["amount_paise"] += to_paise(tx.amount)
        entry["total_spent_paise"] += to_paise(tx.amount)
        entry["transaction_count"] += 1
    return sorted(totals.values(), key=lambda row: row["total_spent_paise"], reverse=True)


def _report_records(db: Session, org_id: int, report_type: str) -> list[dict[str, Any]]:
    transactions = _org_transactions(db, org_id)
    kind = (report_type or "").strip().lower()
    if kind == "employees":
        return _employee_records(db, org_id)
    if kind == "finance":
        return _finance_user_records(db, org_id)
    if kind == "departments":
        return _department_records(db, org_id)
    if kind == "vendors":
        return [*_vendor_records(db, org_id), *_merchant_records(db, org_id)]
    if kind == "wallet":
        return [{"id": "wallet", **_money_summary(db, org_id)}, *_wallet_ledger(db, org_id, transactions)]
    if kind == "policies":
        return _policy_records(db, org_id)
    if kind == "ledger":
        return [
            {
                "id": string_id(tx.id),
                "type": tx.kind,
                "amount_paise": to_paise(tx.amount),
                "status": tx.status,
                "from_account": tx.from_account,
                "to_account": tx.to_account,
                "description": tx.reason or "",
                "created_at": iso_utc(tx.created_at) or "",
            }
            for tx in transactions
        ]
    if kind == "allowances":
        users = _org_users(db, org_id)
        return [
            {
                "id": string_id(token.id),
                "employee_id": string_id(token.owner_id),
                "employee_name": users[token.owner_id].full_name if token.owner_id in users else "",
                "initial_paise": to_paise(token.initial_amount),
                "remaining_paise": to_paise(token.remaining),
                "spent_paise": max(to_paise(token.initial_amount) - to_paise(token.remaining), 0),
                "status": token.status,
                "created_at": iso_utc(token.created_at) or "",
            }
            for token in _org_tokens(db, org_id)
        ]
    if kind == "services":
        return _service_items(db, org_id)
    if kind == "subscription":
        payload = _subscription_payload(db, org_id)
        return [
            {
                "id": "subscription",
                **payload["subscription"],
                **payload["usage"],
                **payload["reminder"],
            },
            *list_records(db, org_id, "renewal_requests"),
        ]
    if kind == "security":
        return [
            _serialize_audit(db, event)
            for event in _audit_rows(db, org_id, 100)
            if any(
                token in event.action
                for token in ("auth", "password", "access", "account", "login", "logout")
            )
        ]
    if kind == "transactions":
        return [
            {
                "id": string_id(tx.id),
                "type": tx.kind,
                "amount_paise": to_paise(tx.amount),
                "status": tx.status,
                "description": tx.reason or tx.kind.replace("_", " ").title(),
                "created_at": iso_utc(tx.created_at) or "",
            }
            for tx in transactions
            if tx.kind in ("payment", "payment_attempt", "company_payment", "escrow_release")
        ]
    if kind == "variance":
        spending = {row["employee_id"]: row["total_spent_paise"] for row in _employee_spending(db, org_id)}
        return [
            {
                **department,
                "spent_paise": sum(
                    spending.get(person["employee_id"], 0)
                    for person in _employee_records(db, org_id)
                    if person["department_id"] == department["id"]
                    or person["department_name"] == department["name"]
                ),
            }
            for department in _department_records(db, org_id)
        ]
    if kind == "vendor_payments":
        return [
            {
                "id": string_id(tx.id),
                "vendor_code": tx.to_account.split(":", 1)[1] if ":" in tx.to_account else "",
                "amount_paise": to_paise(tx.amount),
                "status": tx.status,
                "description": tx.reason or tx.kind.replace("_", " ").title(),
                "created_at": iso_utc(tx.created_at) or "",
            }
            for tx in transactions
            if tx.kind in ("company_payment", "escrow_release", "payment")
            and tx.status == "settled"
        ]
    if kind == "spending_limits":
        return [
            {
                "id": policy["id"],
                "policy_name": policy["policy_name"],
                "status": policy["status"],
                "daily_spending_limit_paise": policy["daily_spending_limit_paise"],
                "per_tx_limit_paise": policy["per_tx_limit_paise"],
                "used_amount_paise": policy["used_amount_paise"],
            }
            for policy in _policy_records(db, org_id)
        ]
    if kind == "expirations":
        return [
            {
                "id": string_id(token.id),
                "remaining_paise": to_paise(token.remaining),
                "status": token.status,
                "valid_until": iso_utc(token.valid_until) or "",
            }
            for token in sorted(_org_tokens(db, org_id), key=lambda row: row.valid_until)
        ]
    if kind == "support":
        return _support_tickets(db, org_id)
    if kind == "audit":
        return [_serialize_audit(db, event) for event in _audit_rows(db, org_id, 100)]
    return []


def _check_email_available(db: Session, email: str) -> None:
    if db.scalar(select(User).where(func.lower(User.email) == email.strip().lower())):
        raise HTTPException(status_code=409, detail="That email is already registered.")


def _new_user(
    db: Session,
    org_id: int,
    email: str,
    full_name: str,
    role: str,
    requested_password: str | None,
) -> tuple[User, str]:
    password = (requested_password or "").strip() or secrets.token_urlsafe(12)
    if len(password) < 12:
        raise bad_request("Password must be at least 12 characters long.")
    person = User(
        email=email.strip().lower(),
        full_name=full_name.strip(),
        password_hash=hash_password(password),
        provisioned_password=password,
        role=role,
        organization_id=org_id,
    )
    db.add(person)
    db.flush()
    return person, password


# ---------------------------------------------------------------------------
# Profile / dashboard
# ---------------------------------------------------------------------------


@router.get("/api/organization/profile")
@limiter.limit("60/minute")
def get_organization_profile(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    org = _organization(db, org_id)
    stored = get_record(db, org_id, "org_profile", "profile") or {}
    organization = {
        **stored,
        "id": string_id(org.id),
        "name": org.name,
        "status": org.status,
        "plan": org.plan,
        "plan_name": stored.get("plan_name") or org.plan.title(),
        "cin": org.cin_number or stored.get("cin") or "",
        "gstin": org.gst_number or stored.get("gstin") or "",
        "pan": stored.get("pan") or "",
        "contact_email": stored.get("contact_email") or stored.get("email") or "",
        "phone": stored.get("phone") or "",
        "address": stored.get("address") or "",
        "created_at": iso_utc(org.created_at) or "",
    }
    defaults = {
        "dual_control_enabled": True,
        "maker_checker_threshold": 50000,
        "approval_grace_hours": 24,
    }
    approval_rules = {**defaults, **(stored.get("approvalRules") or {}), **(stored.get("approval_rules") or {})}
    for key in ("dual_control_enabled", "maker_checker_threshold", "approval_grace_hours"):
        if key in stored:
            approval_rules[key] = stored[key]
    return {
        "organization": organization,
        "subscription": _subscription_payload(db, org_id)["subscription"],
        "approvalRules": approval_rules,
    }


@router.put("/api/organization/profile")
@limiter.limit("60/minute")
def update_organization_profile(request: Request, data: OrgProfileUpdate, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    org = _organization(db, org_id)
    stored = get_record(db, org_id, "org_profile", "profile") or {}
    changes = {key: value for key, value in data.model_dump(exclude_none=True).items() if key != "id"}
    merged = {**stored, **changes}
    if "name" in changes and changes["name"]:
        org.name = str(changes["name"]).strip()
    approval_rules = dict(stored.get("approvalRules") or {})
    for key in ("dual_control_enabled", "maker_checker_threshold", "approval_grace_hours"):
        if key in changes:
            approval_rules[key] = changes[key]
    if approval_rules:
        merged["approvalRules"] = approval_rules
    put_record(db, org_id, "org_profile", "profile", merged)
    audit(db, user, "org.profile_updated", "organization", str(org.id), {"fields": sorted(changes)})
    db.commit()
    return {"success": True, "message": "Organization profile updated."}


@router.get("/api/organization/dashboard")
@limiter.limit("60/minute")
def get_organization_dashboard(request: Request, db: DbSession, user: OrgFinanceUser):
    org_id = org_scope(user)
    employees = _employee_records(db, org_id)
    finance_users = _finance_user_records(db, org_id)
    departments = _department_records(db, org_id, employees)
    vendors = _vendor_records(db, org_id)
    merchants = _merchant_records(db, org_id)
    services = db.scalars(
        select(func.count(FinanceService.id)).where(
            FinanceService.organization_id == org_id,
            FinanceService.enabled.is_(True),
        )
    ).one()
    users = _org_users(db, org_id, ("employee",))
    money = _money_summary(db, org_id)
    # The dashboard screen types these KPI fields as camelCase in
    # frontend/src/lib/orgadmin.ts. The wallet screen reads the snake_case
    # fields from /api/organization/wallet, so only convert them here.
    summary = {
        "totalEmployees": max(len(employees), len(users)),
        "financeTeamCount": max(
            len(finance_users),
            len(_org_users(db, org_id, ("finance",))),
        ),
        "totalDepartments": len(departments),
        "verifiedVendors": sum(1 for vendor in vendors if vendor["status"] == "verified")
        + sum(1 for merchant in merchants if merchant["verification_status"] == "verified"),
        "enabledServices": int(services or 0),
        "totalFundsPaise": money["total_funds_paise"],
        "availablePaise": money["available_paise"],
        "allocatedPaise": money["allocated_paise"],
        "reservedPaise": money["reserved_paise"],
        "totalExpensesPaise": money["total_expenses_paise"],
    }
    return {
        "summary": summary,
        "departments": departments,
        "recentActivities": [_serialize_audit(db, event) for event in _audit_rows(db, org_id, 12)],
        "monthlyData": _monthly_data(_org_transactions(db, org_id)),
    }


# ---------------------------------------------------------------------------
# Employees / finance team / departments
# ---------------------------------------------------------------------------


@router.get("/api/organization/employees")
@limiter.limit("60/minute")
def list_org_employees(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"employees": _employee_records(db, org_scope(user))}


@router.post("/api/organization/employees")
@limiter.limit("60/minute")
def create_org_employee(request: Request, data: OrgEmployeeInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    email = (data.email or "").strip().lower()
    name = str(data.name or data.full_name or "").strip()
    if not name:
        raise bad_request("Employee name is required.")
    _check_email_available(db, email)
    person, _password = _new_user(db, org_id, email, name, "employee", data.password)
    payload = data.model_dump(exclude_none=True)
    payload.pop("password", None)
    payload.pop("full_name", None)
    payload.update(
        {
            "name": name,
            "email": email,
            "employee_id": str(data.employee_id or f"EMP-{person.id:04d}"),
            "status": "active",
            "corporate_allowance_paise": 0,
            "corporate_spent_paise": 0,
            "created_at": _now_iso(),
            "user_id": person.id,
        }
    )
    record = put_record(db, org_id, "org_employees", str(person.id), payload)
    audit(db, user, "org.employee_created", "org_employee", record["id"], {"user_id": person.id})
    db.commit()
    return {"success": True, "id": record["id"], "message": "Employee created."}


@router.put("/api/organization/employees/{employee_id}")
@limiter.limit("60/minute")
def update_org_employee(request: Request, employee_id: str, data: OrgEmployeeUpdate, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_employees", employee_id)
    changes = {key: value for key, value in data.model_dump(exclude_none=True).items() if key != "id"}
    changes.pop("password", None)
    if "full_name" in changes:
        changes["name"] = changes.pop("full_name") or changes.get("name")
    if "email" in changes and changes["email"]:
        changes["email"] = str(changes["email"]).strip().lower()
        _check_email_available(db, changes["email"])
    if "status" in changes:
        person = db.get(User, numeric_id(record.get("user_id")) or -1)
        if person is None or person.organization_id != org_id:
            raise not_found("That person is not in this organization.")
        person.is_active = changes["status"] == "active"
    if "name" in changes and changes["name"]:
        person = db.get(User, numeric_id(record.get("user_id")) or -1)
        if person is not None:
            person.full_name = str(changes["name"]).strip()
    if "email" in changes and changes["email"]:
        person = db.get(User, numeric_id(record.get("user_id")) or -1)
        if person is not None:
            person.email = changes["email"]
    merged = {**record, **changes}
    merged.pop("id", None)
    put_record(db, org_id, "org_employees", employee_id, merged)
    audit(db, user, "org.employee_updated", "org_employee", employee_id, {"fields": sorted(changes)})
    db.commit()
    return {"success": True, "id": employee_id, "message": "Employee updated."}


@router.patch("/api/organization/employees/{employee_id}/status")
@limiter.limit("60/minute")
def set_org_employee_status(
    request: Request, employee_id: str, data: OrgEmployeeStatusUpdate, db: DbSession, user: OrgAdmin
):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_employees", employee_id)
    person = db.get(User, numeric_id(record.get("user_id")) or -1)
    if person is None or person.organization_id != org_id or person.role not in ("employee", "vendor"):
        raise not_found("That person is not in this organization.")
    person.is_active = data.status == "active"
    merged = {**record, "status": data.status}
    merged.pop("id", None)
    put_record(db, org_id, "org_employees", employee_id, merged)
    audit(db, user, "org.employee_status_changed", "org_employee", employee_id, {"status": data.status})
    db.commit()
    return {"success": True, "id": employee_id, "message": "Employee status updated."}


@router.get("/api/organization/finance-users")
@limiter.limit("60/minute")
def list_org_finance_users(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"financeUsers": _finance_user_records(db, org_scope(user))}


@router.post("/api/organization/finance-users")
@limiter.limit("60/minute")
def create_org_finance_user(request: Request, data: OrgFinanceUserInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    email = (data.email or "").strip().lower()
    name = str(data.name or data.full_name or "").strip()
    if not name:
        raise bad_request("Finance user name is required.")
    _check_email_available(db, email)
    person, _password = _new_user(db, org_id, email, name, "finance", data.password)
    payload = data.model_dump(exclude_none=True)
    payload.pop("password", None)
    payload.pop("full_name", None)
    payload.update(
        {
            "name": name,
            "email": email,
            "designation": str(data.designation or "Finance Executive"),
            "permissions_json": data.permissions_json or json.dumps(data.permissions or []),
            "status": "active",
            "created_at": _now_iso(),
            "user_id": person.id,
        }
    )
    record = put_record(db, org_id, "org_finance_users", str(person.id), payload)
    audit(db, user, "org.finance_user_created", "org_finance_user", record["id"], {"user_id": person.id})
    db.commit()
    return {"success": True, "id": record["id"], "message": "Finance user created."}


@router.put("/api/organization/finance-users/{finance_user_id}")
@limiter.limit("60/minute")
def update_org_finance_user(
    request: Request, finance_user_id: str, data: OrgFinanceUserUpdate, db: DbSession, user: OrgAdmin
):
    import json

    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_finance_users", finance_user_id)
    changes = {key: value for key, value in data.model_dump(exclude_none=True).items() if key != "id"}
    if "full_name" in changes:
        changes["name"] = changes.pop("full_name") or changes.get("name")
    if "permissions" in changes:
        changes["permissions_json"] = json.dumps(changes.pop("permissions") or [])
    if "email" in changes and changes["email"]:
        changes["email"] = str(changes["email"]).strip().lower()
        _check_email_available(db, changes["email"])
    if "status" in changes:
        person = db.get(User, numeric_id(record.get("user_id")) or -1)
        if person is None or person.organization_id != org_id:
            raise not_found("That person is not in this organization.")
        person.is_active = changes["status"] == "active"
    person = db.get(User, numeric_id(record.get("user_id")) or -1)
    if person is not None:
        if changes.get("name"):
            person.full_name = str(changes["name"]).strip()
        if changes.get("email"):
            person.email = changes["email"]
    merged = {**record, **changes}
    merged.pop("id", None)
    put_record(db, org_id, "org_finance_users", finance_user_id, merged)
    audit(db, user, "org.finance_user_updated", "org_finance_user", finance_user_id, {"fields": sorted(changes)})
    db.commit()
    return {"success": True, "id": finance_user_id, "message": "Finance user updated."}


@router.get("/api/organization/departments")
@limiter.limit("60/minute")
def list_org_departments(request: Request, db: DbSession, user: BusinessUser):
    return {"departments": _department_records(db, org_scope(user))}


@router.post("/api/organization/departments")
@limiter.limit("60/minute")
def create_org_department(request: Request, data: OrgDepartmentInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    name = data.name.strip()
    code = (data.code or "").strip() or re.sub(r"[^A-Za-z0-9]+", "-", name.upper()).strip("-") or _short_id()
    record_id = _short_id()
    payload = {
        **data.model_dump(exclude_none=True),
        "name": name,
        "code": code[:40],
        "description": str(data.description or ""),
        "budget_paise": _paise(data.budget_paise),
        "status": data.status,
        "created_at": _now_iso(),
    }
    record = put_record(db, org_id, "departments", record_id, payload)
    audit(db, user, "org.department_created", "org_department", record["id"], {"code": code})
    db.commit()
    return {"success": True, "id": record["id"], "message": "Department created."}


@router.put("/api/organization/departments/{department_id}")
@limiter.limit("60/minute")
def update_org_department(
    request: Request, department_id: str, data: OrgDepartmentInput, db: DbSession, user: OrgAdmin
):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "departments", department_id)
    changes = {key: value for key, value in data.model_dump(exclude_none=True).items() if key != "id"}
    if "budget_paise" in changes:
        changes["budget_paise"] = _paise(changes["budget_paise"])
    merged = {**record, **changes}
    merged.pop("id", None)
    put_record(db, org_id, "departments", department_id, merged)
    audit(db, user, "org.department_updated", "org_department", department_id, {"fields": sorted(changes)})
    db.commit()
    return {"success": True, "id": department_id, "message": "Department updated."}


# ---------------------------------------------------------------------------
# Company vendors directory (separate from the vendor portal)
# ---------------------------------------------------------------------------


@router.get("/api/organization/vendors")
@limiter.limit("60/minute")
def list_org_vendors(request: Request, db: DbSession, user: OrgFinanceUser):
    org_id = org_scope(user)
    return {"vendors": _vendor_records(db, org_id), "merchants": _merchant_records(db, org_id)}


@router.post("/api/organization/vendors")
@limiter.limit("60/minute")
def create_org_vendor(request: Request, data: OrgVendorInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    payload = data.model_dump(exclude_none=True)
    payload.pop("id", None)
    status = str(payload.pop("status", "pending") or "pending").lower()
    if status not in ("verified", "pending", "rejected", "suspended"):
        status = "pending"
    record_id = _short_id()
    payload.update(
        {
            "vendor_code": str(data.vendor_code or f"VEND-{record_id[:6].upper()}"),
            "name": data.name.strip(),
            "category": str(data.category or "other"),
            "status": status,
            "created_at": _now_iso(),
        }
    )
    record = put_record(db, org_id, "company_vendors", record_id, payload)
    audit(db, user, "org.vendor_created", "company_vendor", record["id"], {"status": status})
    db.commit()
    return {"success": True, "id": record["id"], "message": "Vendor directory entry created."}


@router.get("/api/organization/merchant-codes")
@limiter.limit("60/minute")
def list_org_merchant_codes(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"merchants": _merchant_records(db, org_scope(user))}


# ---------------------------------------------------------------------------
# Wallet / policies
# ---------------------------------------------------------------------------


@router.get("/api/organization/wallet")
@limiter.limit("60/minute")
def get_org_wallet(request: Request, db: DbSession, user: OrgFinanceUser):
    org_id = org_scope(user)
    return {"wallet": _money_summary(db, org_id), "ledger": _wallet_ledger(db, org_id)}


@router.get("/api/organization/policies")
@limiter.limit("60/minute")
def list_org_policies(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"policies": _policy_records(db, org_scope(user))}


@router.post("/api/organization/policies")
@limiter.limit("60/minute")
def create_org_policy(request: Request, data: OrgPolicyInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    payload = data.model_dump(exclude_none=True)
    payload.pop("id", None)
    for field in PAISE_FIELDS:
        payload[field] = _paise(payload.get(field))
    status = "draft" if data.is_draft else "pending"
    payload.update(
        {
            "status": status,
            "created_at": _now_iso(),
            "submitted_at": _now_iso(),
            "created_by": user.email,
            "submitted_by": user.email,
        }
    )
    record = put_record(db, org_id, "org_policies", _short_id(), payload)
    audit(db, user, "org.policy_submitted", "org_policy", record["id"], {"status": status})
    db.commit()
    return {
        "success": True,
        "policyId": record["id"],
        "status": status,
        "message": "Corporate policy submitted.",
    }


@router.get("/api/organization/policies/{policy_id}/timeline")
@limiter.limit("60/minute")
def get_org_policy_timeline(request: Request, policy_id: str, db: DbSession, user: OrgFinanceUser):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_policies", policy_id)
    policies = [policy for policy in _policy_records(db, org_id) if policy["id"] == policy_id]
    policy = policies[0] if policies else {**record, "id": policy_id}
    employees = _employee_records(db, org_id)
    selected_people = set(record.get("employee_ids") or [])
    selected_people.update(str(item.get("id") or item.get("employee_id") or "") for item in record.get("employees") or [])
    people = [
        employee
        for employee in employees
        if not selected_people
        or employee["id"] in selected_people
        or employee["employee_id"] in selected_people
    ]
    merchants = _merchant_records(db, org_id)
    selected_codes = set(record.get("merchant_codes") or [])
    selected_codes.update(str(item.get("code") or item.get("merchant_code") or "") for item in record.get("merchants") or [])
    merchant_rows = [
        merchant
        for merchant in merchants
        if not selected_codes or merchant["merchant_code"] in selected_codes
    ]
    events = db.scalars(
        select(AuditEvent).where(
            AuditEvent.organization_id == org_id,
            AuditEvent.object_type == "org_policy",
            AuditEvent.object_id == policy_id,
        ).order_by(AuditEvent.created_at, AuditEvent.id)
    ).all()
    timeline = []
    for event in events:
        timeline.append(
            {
                "id": string_id(event.id),
                "event": event.action.replace(".", " ").replace("_", " ").title(),
                "action": event.action,
                "actor": _user_email(db, event.actor_id),
                "details": event.details or {},
                "created_at": iso_utc(event.created_at) or "",
            }
        )
    if not timeline:
        timeline.append(
            {
                "id": f"submitted-{policy_id}",
                "event": "Policy submitted",
                "action": "org.policy_submitted",
                "actor": str(record.get("submitted_by") or ""),
                "details": {},
                "created_at": str(record.get("submitted_at") or record.get("created_at") or ""),
            }
        )
    return {"policy": policy, "employees": people, "merchants": merchant_rows, "timeline": timeline}


@router.post("/api/organization/policies/{policy_id}/approve")
@limiter.limit("60/minute")
def approve_org_policy(
    request: Request, policy_id: str, data: PolicyApproveInput, db: DbSession, user: OrgAdmin
):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_policies", policy_id)
    allocation_reference = f"ALLOC-{_short_id().upper()}"
    merged = {**record}
    merged.pop("id", None)
    merged.update(
        {
            "status": "approved",
            "approved_amount_paise": _paise(record.get("approved_amount_paise")) or _paise(record.get("requested_amount_paise")),
            "reviewed_by": user.email,
            "reviewed_at": _now_iso(),
            "finance_comments": str(data.comments or ""),
            "allocation_reference": allocation_reference,
            "allocation_completed_at": _now_iso(),
        }
    )
    put_record(db, org_id, "org_policies", policy_id, merged)
    audit(db, user, "org.policy_approved", "org_policy", policy_id, {"allocation_reference": allocation_reference})
    db.commit()
    return {
        "success": True,
        "status": "approved",
        "allocationReference": allocation_reference,
        "message": "Corporate policy approved.",
    }


@router.post("/api/organization/policies/{policy_id}/reject")
@limiter.limit("60/minute")
def reject_org_policy(
    request: Request, policy_id: str, data: PolicyRejectInput, db: DbSession, user: OrgAdmin
):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "org_policies", policy_id)
    merged = {**record}
    merged.pop("id", None)
    merged.update(
        {
            "status": "rejected",
            "reviewed_by": user.email,
            "reviewed_at": _now_iso(),
            "rejection_reason": data.rejection_reason,
        }
    )
    put_record(db, org_id, "org_policies", policy_id, merged)
    audit(db, user, "org.policy_rejected", "org_policy", policy_id, {"reason": data.rejection_reason})
    db.commit()
    return {"success": True, "status": "rejected", "message": "Corporate policy rejected."}


# ---------------------------------------------------------------------------
# Services / subscription / reports
# ---------------------------------------------------------------------------


@router.get("/api/organization/services")
@limiter.limit("60/minute")
def list_org_services(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"services": _service_items(db, org_scope(user))}


@router.put("/api/organization/services")
@limiter.limit("60/minute")
def update_org_services(request: Request, data: ServicesUpdateInput, db: DbSession, user: OrgAdmin):
    org_id = org_scope(user)
    changed = 0
    for item in data.services:
        service = resolve_service(db, org_id, item.service_key)
        if service is None:
            raise not_found("Finance service was not found.")
        fields: list[str] = []
        enabled = bool(item.enabled)
        if service.enabled != enabled:
            service.enabled = enabled
            if not enabled:
                # Same rule as /api/finance/services: disabling cancels AutoPay.
                service.autopay_enabled = False
            fields.append("enabled")
        if item.name and item.name.strip() and item.name.strip() != service.name:
            service.name = item.name.strip()
            fields.append("name")
        if fields:
            service.updated_at = utcnow()
            audit(
                db,
                user,
                "org.service_updated",
                "finance_service",
                str(service.id),
                {"service_key": service.service_key, "fields": fields, "enabled": service.enabled},
            )
            changed += 1
    db.commit()
    return {"success": True, "message": f"Updated {changed} service(s)."}


@router.get("/api/organization/subscription")
@limiter.limit("60/minute")
def get_org_subscription(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    payload = _subscription_payload(db, org_id)
    return {
        **payload,
        "renewalRequests": list_records(db, org_id, "renewal_requests"),
    }


@router.post("/api/organization/subscription/renewal-requests")
@limiter.limit("60/minute")
def create_subscription_renewal_request(
    request: Request, data: RenewalRequestInput, db: DbSession, user: OrgAdmin
):
    org_id = org_scope(user)
    org = _organization(db, org_id)
    record_id = _short_id()
    payload = data.model_dump(exclude_none=True)
    payload.update(
        {
            "requested_plan": str(
                data.requested_plan or data.requestedPlan or data.plan_name or org.plan or "Enterprise Plus"
            ),
            "duration_months": int(data.duration_months or data.durationMonths or 12),
            "notes": str(data.notes or ""),
            "status": "pending",
            "requested_by": user.email,
            "created_at": _now_iso(),
        }
    )
    record = put_record(db, org_id, "renewal_requests", record_id, payload)
    audit(db, user, "org.renewal_requested", "renewal_request", record["id"], {"plan": payload["requested_plan"]})
    db.commit()
    return {"success": True, "requestId": record["id"], "message": "Renewal request submitted."}


@router.get("/api/organization/reports")
@limiter.limit("60/minute")
def get_org_report(
    request: Request,
    report_type: Annotated[str, Query(alias="type")],
    db: DbSession,
    user: OrgFinanceUser,
):
    return {"reportType": report_type, "records": _report_records(db, org_scope(user), report_type)}


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------


@router.get("/api/notifications")
@limiter.limit("60/minute")
def list_notifications(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    _seed_notifications(db, org_id, user)
    notifications = _notification_records(db, org_id, user.id)
    return {
        "notifications": notifications,
        "unreadCount": sum(1 for notification in notifications if not notification["is_read"]),
    }


@router.patch("/api/notifications/{notification_id}/read")
@limiter.limit("60/minute")
def mark_notification_read(request: Request, notification_id: str, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    record = _record_or_404(db, org_id, "notifications", notification_id)
    owner = record.get("owner_id")
    if owner not in (None, "", str(user.id)):
        raise not_found("Notification not found.")
    record["is_read"] = 1
    record.pop("id", None)
    put_record(db, org_id, "notifications", notification_id, record)
    audit(db, user, "org.notification_read", "notification", notification_id, {})
    db.commit()
    return {"success": True}


@router.post("/api/notifications/read-all")
@limiter.limit("60/minute")
def mark_all_notifications_read(request: Request, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    unread = [row for row in _notification_records(db, org_id, user.id) if not row["is_read"]]
    for notification in unread:
        record = _record_or_404(db, org_id, "notifications", notification["id"])
        record["is_read"] = 1
        record.pop("id", None)
        put_record(db, org_id, "notifications", notification["id"], record)
    if unread:
        audit(db, user, "org.notifications_read_all", "notification", "all", {"count": len(unread)})
        db.commit()
    return {"success": True}


# ---------------------------------------------------------------------------
# Support tickets
# ---------------------------------------------------------------------------


@router.get("/api/organization/support/tickets")
@limiter.limit("60/minute")
def list_org_support_tickets(request: Request, db: DbSession, user: BusinessUser):
    return {"tickets": _support_tickets(db, org_scope(user))}


@router.post("/api/organization/support/tickets")
@limiter.limit("60/minute")
def create_org_support_ticket(request: Request, data: SupportTicketInput, db: DbSession, user: BusinessUser):
    org_id = org_scope(user)
    ticket_number = f"TKT-{_short_id().upper()}"
    record_id = _short_id()
    payload = {
        **data.model_dump(exclude_none=True),
        "ticket_number": ticket_number,
        "subject": data.subject.strip(),
        "message": data.message.strip(),
        "category": str(data.category or "General"),
        "priority": str(data.priority or "normal"),
        "status": "open",
        "user_email": user.email,
        "owner_id": str(user.id),
        "created_at": _now_iso(),
    }
    record = put_record(db, org_id, "support_tickets", record_id, payload)
    audit(db, user, "org.support_ticket_created", "support_ticket", record["id"], {"ticket_number": ticket_number})
    db.commit()
    return {"success": True, "ticketNumber": ticket_number, "message": "Support ticket created."}


# ---------------------------------------------------------------------------
# Monitoring
# ---------------------------------------------------------------------------


@router.get("/api/organization/monitoring/qr-scans")
@limiter.limit("60/minute")
def get_org_monitoring_scans(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"scans": _scan_attempts(db, org_scope(user))}


@router.get("/api/organization/monitoring/treasury-returns")
@limiter.limit("60/minute")
def get_org_monitoring_returns(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"returns": _treasury_returns(db, org_scope(user))}


@router.get("/api/organization/monitoring/employee-spending")
@limiter.limit("60/minute")
def get_org_monitoring_spending(request: Request, db: DbSession, user: OrgFinanceUser):
    return {"spending": _employee_spending(db, org_scope(user))}
