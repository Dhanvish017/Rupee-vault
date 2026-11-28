"""Read/write adapters for the new React super-admin and admin screens.

This router is additive: it only exposes ORM-backed views and platform-catalog
``NewUiRecord`` rows. It does not alter the ledger, policy engine, escrow,
vendor portal, rate limiting, or any existing endpoint. Platform-wide catalog
records (plans, organization details, organization subscriptions) live in the
``organization_id=0`` namespace.

All ids in request paths and responses are strings; integer ORM ids are
converted at the boundary. Money is integer paise only in the UI payloads.
"""

from __future__ import annotations

import calendar
import json
import re
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import AliasChoices, BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select

from app.models import (
    AuditEvent,
    LedgerTransaction,
    NewUiRecord,
    Organization,
    User,
)
from app.security import hash_password
from app.ui_common import (
    DbSession,
    SuperAdmin,
    audit,
    bad_request,
    csv_response,
    get_record,
    iso_utc,
    list_records,
    not_found,
    numeric_id,
    put_record,
    string_id,
    to_paise,
)
from app.rate_limit import limiter

router = APIRouter(tags=["new-ui-superadmin"])

CATALOG_ORG_ID = 0
DETAILS_COLLECTION = "organization_details"
SUBSCRIPTIONS_COLLECTION = "subscriptions"
PLANS_COLLECTION = "plans"

ALLOWED_ORG_STATUSES = (
    "pending",
    "under_review",
    "approved",
    "active",
    "rejected",
    "suspended",
    "expired",
)
BILLING_CYCLES = ("monthly", "annual")

CIN_PATTERN = re.compile(r"^[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$")
GSTIN_PATTERN = re.compile(r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
SAFE_RECORD_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

DETAIL_FIELDS = (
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
    "admin_name",
    "admin_email",
    "admin_phone",
    "internal_remarks",
    "suspension_reason",
)


# ---------------------------------------------------------------------------
# Request models (all JSON bodies are validated by Pydantic)
# ---------------------------------------------------------------------------


class _UiInput(BaseModel):
    model_config = ConfigDict(extra="ignore")


class PlanCreateInput(_UiInput):
    id: str | None = None
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    monthly_price_paise: int = Field(default=0, ge=0)
    annual_price_paise: int = Field(default=0, ge=0)
    duration_months: int = Field(default=1, ge=1, le=120)
    max_users: int = Field(default=1, ge=1, le=1_000_000)
    max_transaction_limit_paise: int = Field(default=0, ge=0)
    features: list[str] = Field(default_factory=list)
    grace_period_days: int = Field(default=0, ge=0, le=365)
    status: Literal["active", "inactive"] = "active"


class PlanUpdateInput(_UiInput):
    code: str | None = Field(default=None, min_length=1, max_length=40)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    monthly_price_paise: int | None = Field(default=None, ge=0)
    annual_price_paise: int | None = Field(default=None, ge=0)
    duration_months: int | None = Field(default=None, ge=1, le=120)
    max_users: int | None = Field(default=None, ge=1, le=1_000_000)
    max_transaction_limit_paise: int | None = Field(default=None, ge=0)
    features: list[str] | None = None
    grace_period_days: int | None = Field(default=None, ge=0, le=365)
    status: Literal["active", "inactive"] | None = None


class OnboardingInput(_UiInput):
    name: str = Field(min_length=1, max_length=160)
    cin: str = ""
    gstin: str = ""
    company_type: str | None = None
    industry: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pin_code: str | None = None
    country: str | None = None
    rep_name: str | None = None
    rep_designation: str | None = None
    rep_email: str | None = None
    rep_phone: str | None = None
    admin_name: str | None = None
    admin_email: str | None = None
    admin_phone: str | None = None
    internal_remarks: str | None = None
    initial_password: str | None = Field(
        default=None, validation_alias=AliasChoices("initialPassword", "initial_password")
    )
    auto_generate_password: bool | None = Field(
        default=None, validation_alias=AliasChoices("autoGeneratePassword", "auto_generate_password")
    )
    subscription_plan_id: str | None = Field(
        default=None, validation_alias=AliasChoices("subscriptionPlanId", "subscription_plan_id")
    )
    billing_cycle: Literal["monthly", "annual"] = Field(
        default="monthly", validation_alias=AliasChoices("billingCycle", "billing_cycle")
    )
    duration_months: int = Field(
        default=1, ge=1, le=120, validation_alias=AliasChoices("durationMonths", "duration_months")
    )
    start_date: str | None = Field(
        default=None, validation_alias=AliasChoices("startDate", "start_date")
    )
    is_draft: bool = Field(default=False, validation_alias=AliasChoices("isDraft", "is_draft"))


class SimpleCompanyInput(_UiInput):
    name: str = Field(min_length=1, max_length=160)
    cin: str = ""
    gstin: str = ""
    company_type: str | None = None
    industry: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pin_code: str | None = None
    country: str | None = None
    status: Literal[
        "pending", "under_review", "approved", "active", "rejected", "suspended", "expired"
    ] | None = None


class OrganizationUpdateInput(_UiInput):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    cin: str | None = None
    gstin: str | None = None
    company_type: str | None = None
    industry: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pin_code: str | None = None
    country: str | None = None
    rep_name: str | None = None
    rep_designation: str | None = None
    rep_email: str | None = None
    rep_phone: str | None = None
    admin_name: str | None = None
    admin_email: str | None = None
    admin_phone: str | None = None
    internal_remarks: str | None = None
    suspension_reason: str | None = Field(
        default=None, validation_alias=AliasChoices("suspensionReason", "suspension_reason")
    )
    status: Literal[
        "pending", "under_review", "approved", "active", "rejected", "suspended", "expired"
    ] | None = None


class OrganizationStatusInput(_UiInput):
    status: Literal[
        "pending", "under_review", "approved", "active", "rejected", "suspended", "expired"
    ]
    remarks: str | None = None
    suspension_reason: str | None = Field(
        default=None, validation_alias=AliasChoices("suspensionReason", "suspension_reason")
    )


class ValidateIdentifiersInput(_UiInput):
    cin: str = ""
    gstin: str = ""
    company_id: str | None = Field(
        default=None, validation_alias=AliasChoices("companyId", "company_id")
    )


class RenewSubscriptionInput(_UiInput):
    duration_months: int = Field(
        default=1, ge=1, le=120, validation_alias=AliasChoices("durationMonths", "duration_months")
    )


class ChangePlanInput(_UiInput):
    plan_id: str = Field(min_length=1, validation_alias=AliasChoices("planId", "plan_id"))
    billing_cycle: Literal["monthly", "annual"] = Field(
        default="monthly", validation_alias=AliasChoices("billingCycle", "billing_cycle")
    )


class AdminStatusInput(_UiInput):
    status: Literal["active", "disabled"]


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_date(value: Any, field: str = "date") -> datetime:
    """Parse an ISO date/datetime from JSON into a UTC datetime."""
    if value is None or value == "":
        return _now()
    if isinstance(value, datetime):
        parsed = value
    else:
        text = str(value).strip().replace("Z", "+00:00")
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            raise bad_request(f"Invalid {field}.")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _add_months(value: datetime, months: int) -> datetime:
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return value.replace(year=year, month=month, day=day)


def _iso(value: datetime | None) -> str:
    return iso_utc(value) or ""


def _temporary_password() -> str:
    return secrets.token_urlsafe(12)


def _identifier_error(kind: str, value: str) -> str | None:
    normalized = (value or "").strip().upper()
    if not normalized:
        return "CIN is required." if kind == "cin" else "GSTIN is required."
    if kind == "cin" and not CIN_PATTERN.fullmatch(normalized):
        return "CIN must be a 21-character corporate identification number."
    if kind == "gstin" and not GSTIN_PATTERN.fullmatch(normalized):
        return "GSTIN must be a valid 15-character GST number."
    return None


def _identifier_taken(
    db: DbSession, column: Any, value: str, exclude_org_id: int | None = None
) -> bool:
    normalized = (value or "").strip().upper()
    if not normalized:
        return False
    query = select(func.count()).select_from(Organization).where(func.upper(column) == normalized)
    if exclude_org_id is not None:
        query = query.where(Organization.id != exclude_org_id)
    return bool(db.scalar(query))


def _admin_for_org(db: DbSession, org_id: int | None) -> User | None:
    if org_id is None:
        return None
    return db.scalar(
        select(User)
        .where(User.organization_id == org_id, User.role == "org_admin")
        .order_by(User.id)
    )


def _details_for_org(db: DbSession, org_id: int | None) -> dict[str, Any]:
    if org_id is None:
        return {}
    return get_record(db, CATALOG_ORG_ID, DETAILS_COLLECTION, string_id(org_id)) or {}


def _details_from_input(payload: Any) -> dict[str, Any]:
    details: dict[str, Any] = {}
    for field in DETAIL_FIELDS:
        value = getattr(payload, field, None)
        if value is not None:
            details[field] = value.strip() if isinstance(value, str) else value
    details["updated_at"] = _iso(_now())
    return details


def _plan_price(plan: dict[str, Any], billing_cycle: str) -> int:
    key = "annual_price_paise" if billing_cycle == "annual" else "monthly_price_paise"
    # Plan prices are already integer paise; do not convert again.
    return int(plan.get(key) or 0)


def _default_plans() -> list[dict[str, Any]]:
    created = _iso(_now())
    return [
        {
            "id": "poc",
            "code": "PoC",
            "name": "Proof of Concept",
            "description": "Small pilot workspace for evaluating the platform.",
            "monthly_price_paise": 9900,
            "annual_price_paise": 99000,
            "duration_months": 1,
            "max_users": 5,
            "max_transaction_limit_paise": 10_000_000,
            "features": ["core_wallet", "basic_reports"],
            "grace_period_days": 7,
            "status": "active",
            "created_at": created,
        },
        {
            "id": "starter",
            "code": "Starter",
            "name": "Starter",
            "description": "For growing teams that need routine finance operations.",
            "monthly_price_paise": 49900,
            "annual_price_paise": 499000,
            "duration_months": 12,
            "max_users": 50,
            "max_transaction_limit_paise": 100_000_000,
            "features": ["core_wallet", "basic_reports", "policy_engine", "finance_services"],
            "grace_period_days": 15,
            "status": "active",
            "created_at": created,
        },
        {
            "id": "enterprise",
            "code": "Enterprise",
            "name": "Enterprise",
            "description": "Full platform access with the highest operating limits.",
            "monthly_price_paise": 199900,
            "annual_price_paise": 1999000,
            "duration_months": 12,
            "max_users": 500,
            "max_transaction_limit_paise": 1_000_000_000,
            "features": [
                "core_wallet",
                "basic_reports",
                "policy_engine",
                "finance_services",
                "audit_export",
                "priority_support",
            ],
            "grace_period_days": 30,
            "status": "active",
            "created_at": created,
        },
    ]


def _ensure_default_plans(db: DbSession, user: User) -> list[dict[str, Any]]:
    plans = list_records(db, CATALOG_ORG_ID, PLANS_COLLECTION)
    if plans:
        return plans
    for plan in _default_plans():
        put_record(db, CATALOG_ORG_ID, PLANS_COLLECTION, plan["id"], plan)
        audit(
            db,
            user,
            "subscription_plan.seeded",
            "subscription_plan",
            plan["id"],
            {"code": plan["code"]},
        )
    db.flush()
    return list_records(db, CATALOG_ORG_ID, PLANS_COLLECTION)


def _plan_by_id(db: DbSession, plan_id: str) -> dict[str, Any] | None:
    return get_record(db, CATALOG_ORG_ID, PLANS_COLLECTION, str(plan_id))


def _subscription_values(
    db: DbSession,
    org: Organization,
    record: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Normalize a stored subscription, or synthesize one from the org row."""
    plans = list_records(db, CATALOG_ORG_ID, PLANS_COLLECTION)
    if record is None:
        record = get_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id)) or {}

    if record:
        plan_id = string_id(record.get("plan_id")) or string_id(org.plan)
        plan = next((item for item in plans if item["id"] == plan_id), None) or {}
        start = _parse_date(record.get("start_date"), "start_date")
        expiry = _parse_date(record.get("expiry_date"), "expiry_date")
        status = record.get("status") or "active"
        billing_cycle = record.get("billing_cycle") or "monthly"
        created_at = _parse_date(record.get("created_at"), "created_at")
        amount = int(record.get("amount_paise", plan.get("monthly_price_paise")) or 0)
    else:
        plan = next((item for item in plans if item.get("code") == (org.plan or "PoC")), None)
        if plan is None:
            plan = plans[0] if plans else _default_plans()[0]
        start = _parse_date(iso_utc(org.created_at), "created_at")
        expiry = _add_months(start, int(plan.get("duration_months") or 1))
        status = {
            "active": "active",
            "approved": "active",
            "suspended": "suspended",
            "expired": "expired",
        }.get(org.status, "trial")
        billing_cycle = "annual" if int(plan.get("duration_months") or 1) >= 12 else "monthly"
        created_at = start
        amount = _plan_price(plan, billing_cycle)

    features = record.get("features_json") if record else None
    if features is None:
        features = json.dumps(plan.get("features") or [])

    return {
        "id": string_id(record.get("id")) or string_id(org.id),
        "plan_id": string_id(record.get("plan_id")) or string_id(plan.get("id")) or "poc",
        "plan_name": record.get("plan_name") or plan.get("name") or org.plan or "PoC",
        "plan_code": record.get("plan_code") or plan.get("code") or org.plan or "PoC",
        "plan_description": record.get("plan_description") or plan.get("description") or "",
        "status": status,
        "start_date": _iso(start),
        "expiry_date": _iso(expiry),
        "grace_period_days": int(
            record.get("grace_period_days", plan.get("grace_period_days", 0)) or 0
        ),
        "billing_cycle": billing_cycle,
        "amount_paise": amount,
        "auto_renew": bool(record.get("auto_renew", True)),
        "max_users": int(record.get("max_users", plan.get("max_users", 0)) or 0),
        "max_transaction_limit_paise": int(
            record.get("max_transaction_limit_paise", plan.get("max_transaction_limit_paise", 0)) or 0
        ),
        "features_json": features if isinstance(features, str) else json.dumps(features),
        "created_at": _iso(created_at),
        "days_remaining": (expiry - _now()).days,
    }


def _subscription_summary(values: dict[str, Any]) -> dict[str, Any]:
    keys = (
        "id",
        "plan_id",
        "plan_name",
        "status",
        "start_date",
        "expiry_date",
        "grace_period_days",
        "billing_cycle",
        "max_users",
        "max_transaction_limit_paise",
        "features_json",
    )
    return {key: values[key] for key in keys}


def _org_subscription_record(org: Organization, values: dict[str, Any]) -> dict[str, Any]:
    return {
        **_subscription_summary(values),
        "company_id": string_id(org.id),
        "company_name": org.name,
        "auto_renew": values["auto_renew"],
        "created_at": values["created_at"],
        "days_remaining": values["days_remaining"],
    }


def _subscription_payload(
    plan: dict[str, Any],
    billing_cycle: str,
    start: datetime,
    duration_months: int,
    status: str,
    now: datetime,
) -> dict[str, Any]:
    return {
        "plan_id": string_id(plan.get("id")),
        "plan_name": plan.get("name") or "",
        "plan_code": plan.get("code") or "",
        "plan_description": plan.get("description") or "",
        "billing_cycle": billing_cycle,
        "start_date": _iso(start),
        "expiry_date": _iso(_add_months(start, duration_months)),
        "grace_period_days": int(plan.get("grace_period_days") or 0),
        "amount_paise": _plan_price(plan, billing_cycle),
        "auto_renew": True,
        "status": status,
        "max_users": int(plan.get("max_users") or 0),
        "max_transaction_limit_paise": int(plan.get("max_transaction_limit_paise") or 0),
        "features_json": json.dumps(plan.get("features") or []),
        "created_at": _iso(now),
        "updated_at": _iso(now),
    }


def _organization_record(
    db: DbSession,
    org: Organization,
    *,
    details: dict[str, Any] | None = None,
    admin: User | None = None,
    subscription: dict[str, Any] | None = None,
) -> dict[str, Any]:
    details = _details_for_org(db, org.id) if details is None else details
    admin = _admin_for_org(db, org.id) if admin is None else admin
    user_count = db.scalar(
        select(func.count()).select_from(User).where(User.organization_id == org.id)
    ) or 0
    return {
        "id": string_id(org.id),
        "name": org.name,
        "status": org.status,
        "cin": org.cin_number or "",
        "gstin": org.gst_number or "",
        "company_type": details.get("company_type"),
        "industry": details.get("industry"),
        "address": details.get("address"),
        "city": details.get("city"),
        "state": details.get("state"),
        "pin_code": details.get("pin_code"),
        "country": details.get("country"),
        "rep_name": details.get("rep_name"),
        "rep_designation": details.get("rep_designation"),
        "rep_email": details.get("rep_email"),
        "rep_phone": details.get("rep_phone"),
        "admin_name": details.get("admin_name") or (admin.full_name if admin else None),
        "admin_email": details.get("admin_email") or (admin.email if admin else None),
        "admin_phone": details.get("admin_phone"),
        # Only a provisioned plaintext credential may be surfaced here; never a hash.
        "admin_password": admin.provisioned_password if admin else None,
        "created_at": iso_utc(org.created_at) or "",
        "updated_at": details.get("updated_at") or iso_utc(org.created_at) or "",
        "internal_remarks": details.get("internal_remarks"),
        "suspension_reason": details.get("suspension_reason"),
        "user_count": int(user_count),
        "subscription": _subscription_summary(subscription) if subscription else None,
    }


def _audit_record(
    event: AuditEvent,
    org_names: dict[int | None, str],
    user_emails: dict[int | None, str],
) -> dict[str, Any]:
    details = event.details or {}
    entity = event.object_id or None
    company_id = event.organization_id
    actor_id = event.actor_id
    before = details.get("before")
    after = details.get("after", details)
    return {
        "id": string_id(event.id),
        "company_id": string_id(company_id) if company_id is not None else None,
        "company_name": org_names.get(company_id) if company_id is not None else None,
        "user_id": string_id(actor_id) if actor_id is not None else None,
        "user_email": user_emails.get(actor_id) if actor_id is not None else None,
        "action": event.action,
        "entity_type": event.object_type,
        "entity_id": entity,
        "before_json": json.dumps(before) if before is not None else None,
        "after_json": json.dumps(after) if after else None,
        "ip": details.get("ip"),
        "user_agent": details.get("user_agent"),
        "created_at": iso_utc(event.created_at) or "",
    }


def _audit_context(db: DbSession) -> tuple[dict[int | None, str], dict[int | None, str]]:
    org_names = {org.id: org.name for org in db.scalars(select(Organization)).all()}
    user_emails = {user.id: user.email for user in db.scalars(select(User)).all()}
    return org_names, user_emails


def _organization_or_404(db: DbSession, org_id: Any) -> Organization:
    org_id_int = numeric_id(org_id)
    org = db.get(Organization, org_id_int) if org_id_int is not None else None
    if org is None:
        raise not_found("Organization not found.")
    return org


def _admin_or_404(db: DbSession, user_id: Any) -> User:
    user_id_int = numeric_id(user_id)
    admin = db.get(User, user_id_int) if user_id_int is not None else None
    if admin is None or admin.role != "org_admin":
        raise not_found("Organization admin not found.")
    return admin


def _subscription_or_404(db: DbSession, subscription_id: Any) -> tuple[Organization, dict[str, Any] | None]:
    key = string_id(subscription_id)
    record = get_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, key)
    org_id = numeric_id((record or {}).get("company_id") or key)
    org = db.get(Organization, org_id) if org_id is not None else None
    if org is None:
        raise not_found("Subscription not found.")
    return org, record


def _validate_new_identifiers(
    db: DbSession, cin: str, gstin: str, exclude_org_id: int | None = None
) -> None:
    for kind, value in (("cin", cin), ("gstin", gstin)):
        normalized = (value or "").strip().upper()
        if not normalized:
            continue  # optional for simple company creation / drafts
        error = _identifier_error(kind, normalized)
        if error:
            raise bad_request(error)
        column = Organization.cin_number if kind == "cin" else Organization.gst_number
        if _identifier_taken(db, column, normalized, exclude_org_id):
            label = "CIN" if kind == "cin" else "GSTIN"
            raise HTTPException(status_code=409, detail=f"An organization with that {label} already exists.")


def _subscription_status_for_org(status: str) -> str:
    return {
        "active": "active",
        "approved": "active",
        "suspended": "suspended",
        "expired": "expired",
    }.get(status, "trial")


def _save_subscription_status(db: DbSession, org: Organization, status: str) -> None:
    record = get_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id))
    if not record:
        return
    record["status"] = status
    record["updated_at"] = _iso(_now())
    put_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id), record)


# ---------------------------------------------------------------------------
# Organizations
# ---------------------------------------------------------------------------


@router.get("/api/superadmin/organizations")
@limiter.limit("60/minute")
def superadmin_organizations(
    request: Request,
    db: DbSession,
    user: SuperAdmin,
    status: str | None = None,
    search: str | None = None,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
):
    """Paginated organization directory with counts and synthesized subscriptions."""
    query = select(Organization)
    count_query = select(func.count()).select_from(Organization)
    if status:
        if status not in ALLOWED_ORG_STATUSES:
            return {"organizations": [], "total": 0, "page": page, "limit": limit}
        query = query.where(Organization.status == status)
        count_query = count_query.where(Organization.status == status)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        condition = or_(
            func.lower(Organization.name).like(term),
            func.lower(func.coalesce(Organization.cin_number, "")).like(term),
            func.lower(func.coalesce(Organization.gst_number, "")).like(term),
        )
        query = query.where(condition)
        count_query = count_query.where(condition)

    total = int(db.scalar(count_query) or 0)
    organizations = list(
        db.scalars(query.order_by(Organization.name).offset((page - 1) * limit).limit(limit)).all()
    )
    subscription_records = {
        item["id"]: item for item in list_records(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION)
    }
    rows = []
    for org in organizations:
        subscription = _subscription_values(db, org, subscription_records.get(string_id(org.id)))
        rows.append(_organization_record(db, org, subscription=subscription))
    return {"organizations": rows, "total": total, "page": page, "limit": limit}


@router.get("/api/superadmin/organizations/{org_id}")
@limiter.limit("60/minute")
def superadmin_organization_details(org_id: str, request: Request, db: DbSession, user: SuperAdmin):
    org = _organization_or_404(db, org_id)
    details = _details_for_org(db, org.id)
    admin = _admin_for_org(db, org.id)
    subscription = _subscription_values(db, org)
    users = list(
        db.scalars(select(User).where(User.organization_id == org.id).order_by(User.id)).all()
    )
    transactions = list(
        db.scalars(
            select(LedgerTransaction)
            .where(LedgerTransaction.organization_id == org.id)
            .order_by(LedgerTransaction.created_at.desc())
            .limit(50)
        ).all()
    )
    audit_events = list(
        db.scalars(
            select(AuditEvent)
            .where(
                (AuditEvent.organization_id == org.id)
                | (
                    AuditEvent.organization_id.is_(None)
                    & (AuditEvent.object_id == string_id(org.id))
                )
            )
            .order_by(AuditEvent.created_at.desc())
            .limit(50)
        ).all()
    )
    org_names, user_emails = _audit_context(db)
    audits = [_audit_record(event, org_names, user_emails) for event in audit_events]
    admin_record = None
    if admin is not None:
        admin_record = {
            "id": string_id(admin.id),
            "name": admin.full_name,
            "email": admin.email,
            "phone": details.get("admin_phone"),
            "role": admin.role,
            "status": "active" if admin.is_active else "disabled",
            "last_login_at": None,  # sign-in timestamps are not stored on the User row
            "created_at": iso_utc(admin.created_at) or "",
        }
    payments = [
        {
            "id": string_id(txn.id),
            "amount_paise": to_paise(txn.amount),
            "status": txn.status,
            "created_at": iso_utc(txn.created_at) or "",
        }
        for txn in transactions
    ]
    return {
        "ok": True,
        "organization": _organization_record(
            db, org, details=details, admin=admin, subscription=subscription
        ),
        "admin": admin_record,
        "users": [
            {
                "id": string_id(member.id),
                "email": member.email,
                "role": member.role,
                "created_at": iso_utc(member.created_at) or "",
                "name": member.full_name,
                "phone": details.get("admin_phone") if member.id == (admin.id if admin else None) else None,
                "status": "active" if member.is_active else "disabled",
            }
            for member in users
        ],
        "subscription": {
            **_subscription_summary(subscription),
            "plan_code": subscription["plan_code"],
            "plan_description": subscription["plan_description"],
            "amount_paise": subscription["amount_paise"],
        },
        "transactions": payments,
        "audits": audits,
        "recentPayments": payments[:8],
        "recentAudits": audits[:8],
    }


@router.post("/api/superadmin/organizations")
@limiter.limit("60/minute")
def onboard_organization(request: Request, payload: OnboardingInput, db: DbSession, user: SuperAdmin):
    """Create an organization, its org admin, and the initial subscription record."""
    _ensure_default_plans(db, user)
    name = payload.name.strip()
    if db.scalar(select(func.count()).select_from(Organization).where(func.lower(Organization.name) == name.lower())):
        raise HTTPException(status_code=409, detail="An organization with that name already exists.")

    cin = (payload.cin or "").strip().upper()
    gstin = (payload.gstin or "").strip().upper()
    is_draft = payload.is_draft
    if not is_draft:
        if not cin or not gstin:
            raise bad_request("CIN and GSTIN are required for organization onboarding.")
        _validate_new_identifiers(db, cin, gstin)
        if not payload.admin_email or not EMAIL_PATTERN.fullmatch(payload.admin_email.strip()):
            raise bad_request("A valid organization admin email is required.")
    else:
        for kind, value in (("cin", cin), ("gstin", gstin)):
            if value and _identifier_error(kind, value):
                raise bad_request(f"Invalid {kind.upper()}.")

    plan = None
    if payload.subscription_plan_id:
        plan = _plan_by_id(db, payload.subscription_plan_id)
        if plan is None:
            raise not_found("Subscription plan not found.")
    else:
        plan = next((item for item in list_records(db, CATALOG_ORG_ID, PLANS_COLLECTION) if item.get("code") == "PoC"), None)

    provided_password = payload.initial_password
    generate_password = not provided_password and payload.auto_generate_password is not False
    if provided_password and len(provided_password) < 10:
        raise bad_request("Admin initial password must be at least 10 characters.")
    if not is_draft and not provided_password and not generate_password:
        raise bad_request("An admin initial password is required.")

    org = Organization(
        name=name,
        status="pending" if is_draft else "active",
        plan=(plan or {}).get("code") or "PoC",
        cin_number=cin or None,
        gst_number=gstin or None,
    )
    db.add(org)
    db.flush()

    details = _details_from_input(payload)
    put_record(db, CATALOG_ORG_ID, DETAILS_COLLECTION, string_id(org.id), details)

    admin = None
    temp_password: str | None = None
    if payload.admin_email and EMAIL_PATTERN.fullmatch(payload.admin_email.strip()):
        if provided_password:
            password = provided_password
        elif generate_password:
            password = _temporary_password()
            temp_password = password
        else:
            password = _temporary_password()
            temp_password = password
        admin = User(
            email=payload.admin_email.strip().lower(),
            full_name=(payload.admin_name or "").strip() or payload.admin_email.split("@")[0],
            password_hash=hash_password(password),
            provisioned_password=temp_password,
            role="org_admin",
            organization_id=org.id,
        )
        db.add(admin)
        db.flush()

    now = _now()
    start = _parse_date(payload.start_date, "start_date")
    duration = payload.duration_months or int((plan or {}).get("duration_months") or 1)
    sub_payload = _subscription_payload(
        plan or {},
        payload.billing_cycle,
        start,
        duration,
        "trial" if is_draft else "active",
        now,
    )
    put_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id), sub_payload)

    audit(db, user, "organization.created", "organization", org.id, {"name": org.name, "status": org.status})
    if admin is not None:
        audit(db, user, "organization.admin_created", "user", admin.id, {"organization_id": org.id})
    audit(
        db,
        user,
        "subscription.created",
        "subscription",
        org.id,
        {"organization_id": org.id, "plan_id": sub_payload["plan_id"]},
    )
    db.commit()

    subscription = _subscription_values(db, org, sub_payload)
    return {
        "ok": True,
        "organization": _organization_record(db, org, details=details, admin=admin, subscription=subscription),
        "adminUserId": string_id(admin.id) if admin else None,
        "tempPassword": temp_password,
    }


@router.put("/api/superadmin/organizations/{org_id}")
@limiter.limit("60/minute")
def update_organization(org_id: str, payload: OrganizationUpdateInput, request: Request, db: DbSession, user: SuperAdmin):
    org = _organization_or_404(db, org_id)
    changed: list[str] = []
    if payload.name is not None:
        name = payload.name.strip()
        duplicate = db.scalar(
            select(func.count())
            .select_from(Organization)
            .where(func.lower(Organization.name) == name.lower(), Organization.id != org.id)
        )
        if duplicate:
            raise HTTPException(status_code=409, detail="An organization with that name already exists.")
        if name != org.name:
            org.name = name
            changed.append("name")
    if payload.cin is not None:
        cin = payload.cin.strip().upper()
        if cin:
            error = _identifier_error("cin", cin)
            if error:
                raise bad_request(error)
            if _identifier_taken(db, Organization.cin_number, cin, org.id):
                raise HTTPException(status_code=409, detail="An organization with that CIN already exists.")
        org.cin_number = cin or None
        changed.append("cin")
    if payload.gstin is not None:
        gstin = payload.gstin.strip().upper()
        if gstin:
            error = _identifier_error("gstin", gstin)
            if error:
                raise bad_request(error)
            if _identifier_taken(db, Organization.gst_number, gstin, org.id):
                raise HTTPException(status_code=409, detail="An organization with that GSTIN already exists.")
        org.gst_number = gstin or None
        changed.append("gstin")

    details = _details_for_org(db, org.id)
    for field in DETAIL_FIELDS:
        value = getattr(payload, field, None)
        if value is not None:
            details[field] = value.strip() if isinstance(value, str) else value
            changed.append(field)
    if changed:
        details["updated_at"] = _iso(_now())
        put_record(db, CATALOG_ORG_ID, DETAILS_COLLECTION, string_id(org.id), details)

    admin = _admin_for_org(db, org.id)
    if admin is not None:
        if payload.admin_name is not None and payload.admin_name.strip() != admin.full_name:
            admin.full_name = payload.admin_name.strip()
            changed.append("admin_name")
        if payload.admin_email is not None:
            email = payload.admin_email.strip().lower()
            if not EMAIL_PATTERN.fullmatch(email):
                raise bad_request("A valid organization admin email is required.")
            clash = db.scalar(select(func.count()).select_from(User).where(func.lower(User.email) == email, User.id != admin.id))
            if clash:
                raise HTTPException(status_code=409, detail="That email is already registered.")
            if email != admin.email:
                admin.email = email
                changed.append("admin_email")

    status_changed = False
    if payload.status is not None and payload.status != org.status:
        org.status = payload.status
        status_changed = True
        changed.append("status")
        _save_subscription_status(db, org, _subscription_status_for_org(org.status))

    audit(db, user, "organization.updated", "organization", org.id, {"fields": sorted(set(changed))})
    if status_changed:
        audit(
            db,
            user,
            "organization.status_changed",
            "organization",
            org.id,
            {"status": org.status, "suspension_reason": details.get("suspension_reason")},
        )
    db.commit()

    subscription = _subscription_values(db, org)
    return {
        "ok": True,
        "organization": _organization_record(
            db, org, details=details, admin=admin, subscription=subscription
        ),
    }


@router.post("/api/superadmin/organizations/{org_id}/status")
@limiter.limit("60/minute")
def change_organization_status(
    org_id: str, payload: OrganizationStatusInput, request: Request, db: DbSession, user: SuperAdmin
):
    org = _organization_or_404(db, org_id)
    previous = org.status
    org.status = payload.status
    details = _details_for_org(db, org.id)
    if payload.remarks is not None:
        details["internal_remarks"] = payload.remarks
    if payload.suspension_reason is not None:
        details["suspension_reason"] = payload.suspension_reason
    details["updated_at"] = _iso(_now())
    put_record(db, CATALOG_ORG_ID, DETAILS_COLLECTION, string_id(org.id), details)
    _save_subscription_status(db, org, _subscription_status_for_org(org.status))
    audit(
        db,
        user,
        "organization.status_changed",
        "organization",
        org.id,
        {
            "from": previous,
            "status": org.status,
            "remarks": payload.remarks,
            "suspension_reason": payload.suspension_reason,
        },
    )
    audit(
        db,
        user,
        "subscription.status_changed",
        "subscription",
        org.id,
        {"status": _subscription_status_for_org(org.status)},
    )
    db.commit()
    return {"ok": True, "status": org.status}


@router.post("/api/superadmin/validate-identifiers")
@limiter.limit("60/minute")
def validate_identifiers(request: Request, payload: ValidateIdentifiersInput, db: DbSession, user: SuperAdmin):
    exclude = numeric_id(payload.company_id)
    result: dict[str, dict[str, Any]] = {}
    for kind, value in (("cin", payload.cin), ("gstin", payload.gstin)):
        normalized = (value or "").strip().upper()
        error = _identifier_error(kind, normalized)
        item: dict[str, Any] = {"valid": error is None}
        if error:
            item["error"] = error
        else:
            column = Organization.cin_number if kind == "cin" else Organization.gst_number
            duplicate = _identifier_taken(db, column, normalized, exclude)
            if duplicate:
                item["duplicate"] = True
                item["error"] = "This identifier is already registered."
        result[kind] = item
    return result


# ---------------------------------------------------------------------------
# Plan and subscription catalog
# ---------------------------------------------------------------------------


@router.get("/api/superadmin/plans")
@limiter.limit("60/minute")
def list_plans(request: Request, db: DbSession, user: SuperAdmin):
    plans = _ensure_default_plans(db, user)
    db.commit()
    return {"plans": plans}


@router.post("/api/superadmin/plans")
@limiter.limit("60/minute")
def create_plan(request: Request, payload: PlanCreateInput, db: DbSession, user: SuperAdmin):
    _ensure_default_plans(db, user)
    plan_id = payload.id.strip() if payload.id else uuid.uuid4().hex[:12]
    if not SAFE_RECORD_ID.fullmatch(plan_id):
        raise bad_request("Plan id may only contain letters, digits, '-' and '_'.")
    if _plan_by_id(db, plan_id) is not None:
        raise HTTPException(status_code=409, detail="A plan with that id already exists.")
    plan = {
        "id": plan_id,
        **payload.model_dump(exclude={"id"}),
        "created_at": _iso(_now()),
    }
    stored = put_record(db, CATALOG_ORG_ID, PLANS_COLLECTION, plan_id, plan)
    audit(db, user, "subscription_plan.created", "subscription_plan", plan_id, {"code": plan["code"]})
    db.commit()
    return {"ok": True, "plan": stored}


@router.put("/api/superadmin/plans/{plan_id}")
@limiter.limit("60/minute")
def update_plan(plan_id: str, payload: PlanUpdateInput, request: Request, db: DbSession, user: SuperAdmin):
    plan = _plan_by_id(db, plan_id)
    if plan is None:
        raise not_found("Subscription plan not found.")
    plan.update(payload.model_dump(exclude_unset=True))
    stored = put_record(db, CATALOG_ORG_ID, PLANS_COLLECTION, string_id(plan_id), plan)
    audit(db, user, "subscription_plan.updated", "subscription_plan", string_id(plan_id), {"fields": sorted(payload.model_fields_set)})
    db.commit()
    return {"ok": True, "plan": stored}


@router.get("/api/superadmin/subscriptions")
@limiter.limit("60/minute")
def list_org_subscriptions(request: Request, db: DbSession, user: SuperAdmin):
    organizations = list(db.scalars(select(Organization).order_by(Organization.name)).all())
    records = {
        item["id"]: item for item in list_records(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION)
    }
    return {
        "subscriptions": [
            _org_subscription_record(org, _subscription_values(db, org, records.get(string_id(org.id))))
            for org in organizations
        ]
    }


@router.post("/api/superadmin/subscriptions/{subscription_id}/renew")
@limiter.limit("60/minute")
def renew_subscription(
    subscription_id: str,
    payload: RenewSubscriptionInput,
    request: Request,
    db: DbSession,
    user: SuperAdmin,
):
    org, record = _subscription_or_404(db, subscription_id)
    values = _subscription_values(db, org, record)
    now = _now()
    current_expiry = _parse_date(values["expiry_date"], "expiry_date")
    base = max(current_expiry, now)
    expiry = _add_months(base, payload.duration_months)
    updated = dict(record or {})
    updated.update(
        {
            "plan_id": values["plan_id"],
            "plan_name": values["plan_name"],
            "status": "active",
            "start_date": values["start_date"],
            "expiry_date": _iso(expiry),
            "billing_cycle": values["billing_cycle"],
            "grace_period_days": values["grace_period_days"],
            "amount_paise": values["amount_paise"],
            "auto_renew": values["auto_renew"],
            "max_users": values["max_users"],
            "max_transaction_limit_paise": values["max_transaction_limit_paise"],
            "features_json": values["features_json"],
            "created_at": values["created_at"],
            "updated_at": _iso(now),
        }
    )
    stored = put_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id), updated)
    audit(
        db,
        user,
        "subscription.renewed",
        "subscription",
        org.id,
        {"organization_id": org.id, "duration_months": payload.duration_months, "expiry_date": _iso(expiry)},
    )
    db.commit()
    return {"ok": True, "subscription": _org_subscription_record(org, _subscription_values(db, org, stored))}


@router.post("/api/superadmin/subscriptions/{subscription_id}/change-plan")
@limiter.limit("60/minute")
def change_subscription_plan(
    subscription_id: str,
    payload: ChangePlanInput,
    request: Request,
    db: DbSession,
    user: SuperAdmin,
):
    org, record = _subscription_or_404(db, subscription_id)
    plan = _plan_by_id(db, payload.plan_id)
    if plan is None:
        raise not_found("Subscription plan not found.")
    values = _subscription_values(db, org, record)
    now = _now()
    duration = 12 if payload.billing_cycle == "annual" else 1
    updated = dict(record or {})
    updated.update(
        {
            "plan_id": string_id(plan["id"]),
            "plan_name": plan.get("name") or "",
            "plan_code": plan.get("code") or "",
            "plan_description": plan.get("description") or "",
            "billing_cycle": payload.billing_cycle,
            "start_date": values["start_date"],
            "expiry_date": _iso(_add_months(max(_parse_date(values["expiry_date"]), now), duration)),
            "grace_period_days": int(plan.get("grace_period_days") or 0),
            "amount_paise": _plan_price(plan, payload.billing_cycle),
            "auto_renew": values["auto_renew"],
            "status": "active",
            "max_users": int(plan.get("max_users") or 0),
            "max_transaction_limit_paise": int(plan.get("max_transaction_limit_paise") or 0),
            "features_json": json.dumps(plan.get("features") or []),
            "created_at": values["created_at"],
            "updated_at": _iso(now),
        }
    )
    org.plan = plan.get("code") or plan.get("name") or org.plan
    stored = put_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id), updated)
    audit(
        db,
        user,
        "subscription.plan_changed",
        "subscription",
        org.id,
        {"organization_id": org.id, "plan_id": string_id(plan["id"]), "billing_cycle": payload.billing_cycle},
    )
    db.commit()
    return {"ok": True, "subscription": _org_subscription_record(org, _subscription_values(db, org, stored))}


# ---------------------------------------------------------------------------
# Organization admins
# ---------------------------------------------------------------------------


@router.get("/api/superadmin/admins")
@limiter.limit("60/minute")
def list_org_admins(request: Request, db: DbSession, user: SuperAdmin):
    admins = list(db.scalars(select(User).where(User.role == "org_admin").order_by(User.full_name)).all())
    org_ids = [admin.organization_id for admin in admins if admin.organization_id is not None]
    orgs = {
        org.id: org for org in db.scalars(select(Organization).where(Organization.id.in_(org_ids))).all()
    } if org_ids else {}
    rows = []
    for admin in admins:
        org = orgs.get(admin.organization_id)
        details = _details_for_org(db, admin.organization_id)
        rows.append(
            {
                "id": string_id(admin.id),
                "email": admin.email,
                "name": admin.full_name,
                "phone": details.get("admin_phone"),
                "company_id": string_id(admin.organization_id),
                "company_name": org.name if org else "",
                "role": admin.role,
                "status": "active" if admin.is_active else "disabled",
                # User has no email_verified_at column; the onboarding detail record
                # is the only source for this UI-only field.
                "email_verified_at": details.get("admin_email_verified_at"),
                "created_at": iso_utc(admin.created_at) or "",
                "password": admin.provisioned_password,
            }
        )
    return {"admins": rows}


@router.post("/api/superadmin/admins/{user_id}/reset-password")
@limiter.limit("60/minute")
def reset_org_admin_password(user_id: str, request: Request, db: DbSession, user: SuperAdmin):
    admin = _admin_or_404(db, user_id)
    temporary_password = _temporary_password()
    admin.password_hash = hash_password(temporary_password)
    admin.provisioned_password = temporary_password
    audit(
        db,
        user,
        "admin.password_reset",
        "user",
        admin.id,
        {"organization_id": admin.organization_id},
    )
    db.commit()
    return {"ok": True, "temporaryPassword": temporary_password}


@router.post("/api/superadmin/admins/{user_id}/toggle-status")
@limiter.limit("60/minute")
def toggle_org_admin_status(
    user_id: str, payload: AdminStatusInput, request: Request, db: DbSession, user: SuperAdmin
):
    admin = _admin_or_404(db, user_id)
    previous = "active" if admin.is_active else "disabled"
    admin.is_active = payload.status == "active"
    audit(
        db,
        user,
        "admin.status_changed",
        "user",
        admin.id,
        {"from": previous, "status": payload.status, "organization_id": admin.organization_id},
    )
    db.commit()
    return {"ok": True, "status": payload.status}


# ---------------------------------------------------------------------------
# Audit trail
# ---------------------------------------------------------------------------


def _filtered_audit_events(db: DbSession, search: str | None, action: str | None, company_id: str | None, limit: int):
    query = select(AuditEvent)
    company = numeric_id(company_id)
    if company_id and company is None:
        raise bad_request("companyId must be an organization id.")
    if company is not None:
        query = query.where(AuditEvent.organization_id == company)
    if action and action.strip():
        query = query.where(AuditEvent.action.like(f"%{action.strip()}%"))
    events = list(
        db.scalars(query.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()).limit(limit)).all()
    )
    if not search or not search.strip():
        return events
    org_names, user_emails = _audit_context(db)
    term = search.strip().lower()
    return [
        event
        for event in events
        if term in " ".join(
            str(part or "")
            for part in (
                event.action,
                event.object_type,
                event.object_id,
                org_names.get(event.organization_id),
                user_emails.get(event.actor_id),
                json.dumps(event.details or {}),
            )
        ).lower()
    ]


@router.get("/api/superadmin/audit")
@limiter.limit("60/minute")
def list_audit_logs(
    request: Request,
    db: DbSession,
    user: SuperAdmin,
    search: str | None = None,
    action: str | None = None,
    companyId: str | None = None,
    limit: int = Query(default=100, ge=1, le=1000),
):
    events = _filtered_audit_events(db, search, action, companyId, limit)
    org_names, user_emails = _audit_context(db)
    return {"logs": [_audit_record(event, org_names, user_emails) for event in events]}


@router.get("/api/superadmin/audit/export")
@limiter.limit("60/minute")
def export_audit_logs(
    request: Request,
    db: DbSession,
    user: SuperAdmin,
    search: str | None = None,
    action: str | None = None,
    companyId: str | None = None,
    limit: int = Query(default=100, ge=1, le=1000),
) -> Response:
    events = _filtered_audit_events(db, search, action, companyId, limit)
    org_names, user_emails = _audit_context(db)
    rows = [_audit_record(event, org_names, user_emails) for event in events]
    return csv_response(rows, "audit-logs.csv")


# ---------------------------------------------------------------------------
# Legacy-compatible admin company creation used by AdminCompanies.tsx
# ---------------------------------------------------------------------------


@router.post("/api/admin/companies")
@limiter.limit("60/minute")
def create_admin_company(request: Request, payload: SimpleCompanyInput, db: DbSession, user: SuperAdmin):
    _ensure_default_plans(db, user)
    name = payload.name.strip()
    if db.scalar(select(func.count()).select_from(Organization).where(func.lower(Organization.name) == name.lower())):
        raise HTTPException(status_code=409, detail="An organization with that name already exists.")
    cin = (payload.cin or "").strip().upper()
    gstin = (payload.gstin or "").strip().upper()
    _validate_new_identifiers(db, cin, gstin)

    org = Organization(
        name=name,
        status=payload.status or "active",
        plan="PoC",
        cin_number=cin or None,
        gst_number=gstin or None,
    )
    db.add(org)
    db.flush()
    details = _details_from_input(payload)
    put_record(db, CATALOG_ORG_ID, DETAILS_COLLECTION, string_id(org.id), details)
    plan = next((item for item in list_records(db, CATALOG_ORG_ID, PLANS_COLLECTION) if item.get("code") == "PoC"), None)
    now = _now()
    sub_payload = _subscription_payload(
        plan or {}, "monthly", now, 1, _subscription_status_for_org(org.status), now
    )
    put_record(db, CATALOG_ORG_ID, SUBSCRIPTIONS_COLLECTION, string_id(org.id), sub_payload)
    audit(db, user, "organization.created", "organization", org.id, {"name": org.name, "status": org.status})
    audit(db, user, "subscription.created", "subscription", org.id, {"plan_id": sub_payload["plan_id"]})
    db.commit()
    subscription = _subscription_values(db, org, sub_payload)
    return {
        "ok": True,
        "organization": _organization_record(db, org, details=details, subscription=subscription),
    }


__all__ = ["router"]
