"""Read-first employee adapters for the new React UI.

This router is additive: it only reads the programmable e₹ ledger, allocations,
policies and merchant registry, plus the organisation-scoped JSON records that
back the new screens' notifications and profile extras. QR validation is a pure
read — it never settles, appends ledger rows, reclaims funds or touches escrow.
The QR pay route deliberately refuses to move money and audits the attempt.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.merchant_codes import code_from_scan
from app.models import AuditEvent, LedgerTransaction, Merchant, Organization, Policy, Token, User
from app.policy import evaluate_payment
from app.ui_common import (
    DbSession,
    EmployeeUser,
    audit,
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

QR_PAY_BLOCKED_DETAIL = (
    "Employee QR payments are handled by the existing programmable e₹ gateway; "
    "this adapter is read-only."
)

# Only these profile fields may be client-supplied. Never the role, organisation,
# credentials, name/email or any balance/allowance derived from the ledger.
EDITABLE_PROFILE_FIELDS = (
    "phone",
    "address",
    "department_name",
    "designation",
    "reporting_manager",
    "joining_date",
    "employment_type",
    "dob",
    "gender",
)


class QRValidateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    qr_payload: str = Field(min_length=1, max_length=500)
    amount_paise: int | None = Field(default=None, ge=0, le=100_000_000)


class QRPayInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    policy_id: str = Field(min_length=1, max_length=80)
    merchant_code: str = Field(min_length=1, max_length=80)
    amount_paise: int = Field(gt=0, le=100_000_000)
    idempotency_key: str | None = Field(default=None, max_length=128)
    reference_note: str | None = Field(default=None, max_length=500)
    scan_id: str | None = Field(default=None, max_length=80)


class ProfileUpdateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: str | None = Field(default=None, max_length=40)
    address: str | None = Field(default=None, max_length=320)
    department_name: str | None = Field(default=None, max_length=120)
    designation: str | None = Field(default=None, max_length=120)
    reporting_manager: str | None = Field(default=None, max_length=120)
    joining_date: str | None = Field(default=None, max_length=40)
    employment_type: str | None = Field(default=None, max_length=40)
    dob: str | None = Field(default=None, max_length=40)
    gender: str | None = Field(default=None, max_length=40)


# --------------------------------------------------------------------------- #
# Small read-only serializers/helpers
# --------------------------------------------------------------------------- #


def _as_datetime(value: Any, default: datetime | None = None) -> datetime:
    fallback = default or datetime.now(timezone.utc)
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return fallback
    else:
        return fallback
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _iso_or_now(value: Any) -> str:
    if isinstance(value, datetime):
        return iso_utc(value) or ""
    if isinstance(value, str) and value.strip():
        return value
    return iso_utc(datetime.now(timezone.utc)) or ""


def _config_paise(config: dict, *keys: str) -> int:
    """Read a rupee-denominated policy setting and return integer paise."""
    for key in keys:
        value = config.get(key)
        if value in (None, ""):
            continue
        if key.endswith("_paise"):
            try:
                return max(0, int(value))
            except (TypeError, ValueError):
                continue
        paise = to_paise(value)
        if paise > 0:
            return paise
    return 0


def _owned_tokens(db: Session, org_id: int, user_id: int) -> list[Token]:
    return list(
        db.scalars(
            select(Token)
            .where(Token.organization_id == org_id, Token.owner_id == user_id)
            .order_by(Token.valid_until, Token.id)
        ).all()
    )


def _balances(tokens: list[Token]) -> dict[str, int]:
    allocated = sum((to_paise(token.initial_amount) for token in tokens), 0)
    available = sum((to_paise(token.remaining) for token in tokens), 0)
    return {
        "total_allocated_paise": allocated,
        "available_balance_paise": available,
        "total_spent_paise": max(0, allocated - available),
        # The ERP has no separate reservation ledger; reserved funds stay in balance.
        "reserved_paise": 0,
    }


def _merchant_by_code(db: Session, org_id: int, code: str) -> Merchant | None:
    if not code:
        return None
    return db.scalar(
        select(Merchant).where(
            Merchant.organization_id == org_id, Merchant.merchant_code == code
        )
    )


def _merchant_code_from_account(*accounts: str | None) -> str:
    for account in accounts:
        text = str(account or "")
        if text.startswith("merchant:"):
            return text.split(":", 1)[1]
    return ""


def _account_owner_id(account: str | None) -> int | None:
    text = str(account or "")
    if text.startswith("employee:"):
        return numeric_id(text.split(":", 1)[1])
    return None


def _allowed_merchants(db: Session, org_id: int, config: dict) -> list[dict]:
    """Allowed merchants from the policy config, enriched from the registry."""
    entries: list[dict] = []
    for item in config.get("allowed_merchants") or []:
        if not isinstance(item, dict):
            continue
        code = string_id(item.get("merchant_code") or item.get("code"))
        name = string_id(item.get("merchant_name") or item.get("name") or code)
        if not name:
            continue
        entries.append(
            {
                "merchant_name": name,
                "merchant_code": code,
                "category": string_id(item.get("category") or "other"),
            }
        )
    codes = {string_id(code) for code in (config.get("merchant_ids") or [])}
    codes.update(entry["merchant_code"] for entry in entries if entry["merchant_code"])
    for code in sorted(code for code in codes if code):
        if any(entry["merchant_code"] == code for entry in entries):
            continue
        merchant = _merchant_by_code(db, org_id, code)
        entries.append(
            {
                "merchant_name": merchant.name if merchant else code,
                "merchant_code": code,
                "category": merchant.category if merchant else "other",
            }
        )
    return entries


def _employee_policy(token: Token, policy: Policy | None, db: Session, org_id: int) -> dict:
    config = (policy.config or {}) if policy is not None else {}
    allocated = to_paise(token.initial_amount)
    used = max(0, allocated - to_paise(token.remaining))
    per_tx = _config_paise(config, "max_transaction", "per_payment_cap", "per_tx_limit_paise")
    daily = _config_paise(config, "daily_spending_limit", "daily_limit", "per_day_cap", "daily_spending_limit_paise")
    start = _as_datetime(config.get("valid_from"), policy.created_at if policy else token.created_at)
    end = _as_datetime(config.get("valid_until"), token.valid_until)
    expiry = _as_datetime(token.valid_until)
    status = str(token.status or "active")
    if status == "active" and expiry <= datetime.now(timezone.utc):
        status = "expired"
    reviewed_at = config.get("reviewed_at")
    return {
        "id": string_id(token.id),
        "policy_name": policy.name if policy else "Allocation policy",
        "description": string_id(config.get("description") or config.get("purpose")),
        "policy_type": string_id(config.get("policy_type") or config.get("category") or "corporate_allocation"),
        "currency": string_id(config.get("currency") or "INR"),
        "requested_amount_paise": _config_paise(config, "requested_amount", "requested_amount_paise") or allocated,
        "approved_amount_paise": _config_paise(config, "approved_amount", "approved_amount_paise") or allocated,
        "allocated_amount_paise": allocated,
        "used_amount_paise": used,
        "emp_allocated_paise": allocated,
        "emp_used_paise": used,
        "start_date": iso_utc(start) or "",
        "end_date": iso_utc(end) or "",
        "expiry_date": iso_utc(expiry) or "",
        "daily_spending_limit_paise": daily,
        "per_tx_limit_paise": per_tx,
        "status": status,
        "reviewed_by": string_id(config.get("reviewed_by")),
        "reviewed_at": _iso_or_now(reviewed_at) if reviewed_at else "",
        "allocation_reference": string_id(config.get("allocation_reference") or token.token_uid),
        "finance_comments": string_id(config.get("finance_comments") or config.get("comments")),
        "allowed_merchants": _allowed_merchants(db, org_id, config),
    }


def _ui_status(status: str | None) -> str:
    text = str(status or "").strip().lower()
    if text in {"settled", "success", "completed", "approved", "captured"}:
        return "SUCCESS"
    if text in {"refunded", "refund"}:
        return "REFUNDED"
    if text in {"reversed", "reversal"}:
        return "REVERSED"
    return "FAILED"


def _owned_transactions(
    db: Session, org_id: int, user: User, tokens: list[Token]
) -> list[LedgerTransaction]:
    """Ledger rows belonging to this employee (token, actor or account/payload)."""
    token_ids = {token.id for token in tokens}
    token_uids = {token.token_uid for token in tokens}
    rows = list(
        db.scalars(
            select(LedgerTransaction)
            .where(LedgerTransaction.organization_id == org_id)
            .order_by(LedgerTransaction.id.desc())
        ).all()
    )
    owned: list[LedgerTransaction] = []
    for tx in rows:
        payload = tx.payload or {}
        account_owners = {
            _account_owner_id(tx.from_account),
            _account_owner_id(tx.to_account),
        }
        account_tokens = {
            str(tx.from_account or "").split(":", 1)[1]
            if str(tx.from_account or "").startswith("token:")
            else "",
            str(tx.to_account or "").split(":", 1)[1]
            if str(tx.to_account or "").startswith("token:")
            else "",
        }
        if (
            tx.token_id in token_ids
            or tx.actor_id == user.id
            or user.id in account_owners
            or bool(account_tokens & token_uids)
            or payload.get("token_owner_id") == user.id
            or payload.get("owner_id") == user.id
            or payload.get("employee_id") == user.id
            or payload.get("requester_id") == user.id
        ):
            owned.append(tx)
    return owned


def _transaction_dict(
    tx: LedgerTransaction,
    *,
    db: Session,
    org_id: int,
    user: User,
    tokens_by_id: dict[int, Token],
    policies_by_id: dict[int, Policy],
) -> dict:
    payload = tx.payload or {}
    token = tokens_by_id.get(tx.token_id) if tx.token_id else None
    policy = policies_by_id.get(token.policy_id) if token else None
    merchant_code = _merchant_code_from_account(tx.to_account, tx.from_account) or string_id(
        payload.get("merchant") or payload.get("merchant_code")
    )
    merchant = _merchant_by_code(db, org_id, merchant_code)
    status = _ui_status(tx.status)
    return {
        "id": string_id(tx.id),
        "employee_id": string_id(user.id),
        "policy_id": string_id(
            (token.policy_id if token else None) or payload.get("token_policy_id") or ""
        ),
        "policy_name": (policy.name if policy else string_id(payload.get("policy_name"))) or "Allocation policy",
        "merchant_id": string_id(merchant.id) if merchant else "",
        "merchant_name": (merchant.name if merchant else string_id(payload.get("merchant_name"))) or merchant_code or "Merchant",
        "merchant_code": merchant_code,
        "category": (merchant.category if merchant else string_id(payload.get("category"))) or "other",
        "amount_paise": to_paise(tx.amount),
        "status": status,
        "rejection_reason": string_id(tx.reason) if status == "FAILED" else "",
        "idempotency_key": string_id(payload.get("idempotency_key")),
        "payment_method": "corporate_e_rupee_wallet",
        "receipt_number": string_id(payload.get("receipt_number")) or f"RCPT-{tx.id}",
        "reference_note": string_id(payload.get("description") or payload.get("reference_note")),
        "created_at": iso_utc(tx.created_at) or "",
    }


def _context_maps(
    db: Session, org_id: int, tokens: list[Token]
) -> tuple[dict[int, Token], dict[int, Policy]]:
    tokens_by_id = {token.id: token for token in tokens}
    policy_ids = {token.policy_id for token in tokens}
    policies = list(
        db.scalars(
            select(Policy).where(Policy.organization_id == org_id, Policy.id.in_(policy_ids))
        ).all()
    ) if policy_ids else []
    return tokens_by_id, {policy.id: policy for policy in policies}


def _ledger_dict(tx: LedgerTransaction) -> dict:
    payload = tx.payload or {}
    kind = str(tx.kind or "")
    to_employee = _account_owner_id(tx.to_account) is not None or str(tx.to_account or "").startswith("token:")
    direction = "CREDIT" if (kind in {"issuance", "refund", "deposit"} or to_employee) and kind != "expiry_return" else "DEBIT"
    reference = string_id(payload.get("receipt_number")) or string_id(tx.record_hash)[:12] or string_id(tx.id)
    return {
        "id": string_id(tx.id),
        "created_at": iso_utc(tx.created_at) or "",
        "direction": direction,
        "type": kind or "ledger_entry",
        "amount_paise": to_paise(tx.amount),
        "details": string_id(tx.reason) or kind.replace("_", " ").title(),
        "reference": reference,
    }


def _scan_dict(
    tx: LedgerTransaction,
    *,
    db: Session,
    org_id: int,
    user: User,
    tokens_by_id: dict[int, Token],
    policies_by_id: dict[int, Policy],
) -> dict:
    row = _transaction_dict(
        tx, db=db, org_id=org_id, user=user,
        tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
    )
    rejected = tx.status in {"rejected", "failed", "declined"}
    return {
        "id": row["id"],
        "merchant_name": row["merchant_name"],
        "merchant_code": row["merchant_code"],
        "category": row["category"],
        "amount_paise": row["amount_paise"],
        "scan_status": "REJECTED" if rejected else "ACCEPTED",
        "rejection_reason": string_id(tx.reason) if rejected else "",
        "payment_status": row["status"],
        "scanned_at": row["created_at"],
    }


def _record_scan_dict(record: dict) -> dict:
    return {
        "id": string_id(record.get("id")),
        "merchant_name": string_id(record.get("merchant_name")),
        "merchant_code": string_id(record.get("merchant_code")),
        "category": string_id(record.get("category") or "other"),
        "amount_paise": to_paise(record.get("amount_paise")),
        "scan_status": string_id(record.get("scan_status") or "ACCEPTED"),
        "rejection_reason": string_id(record.get("rejection_reason")),
        "payment_status": string_id(record.get("payment_status") or "FAILED"),
        "scanned_at": _iso_or_now(record.get("scanned_at")),
    }


def _owned_records(db: Session, org_id: int, collection: str, user_id: int) -> list[dict]:
    """Owner-filtered JSON records (filter here, not via JSON SQL comparators)."""
    return [
        record
        for record in list_records(db, org_id, collection)
        if string_id(record.get("owner_id")) == string_id(user_id)
    ]


def _notification_dict(record: dict) -> dict:
    return {
        "id": string_id(record.get("id")),
        "title": string_id(record.get("title")) or "Notification",
        "message": string_id(record.get("message")),
        "type": string_id(record.get("type") or "info"),
        "read": 1 if record.get("read") in (1, True, "1", "true") else 0,
        "created_at": _iso_or_now(record.get("created_at")),
    }


def _notifications(db: Session, user: User, org_id: int, *, seed: bool = True) -> list[dict]:
    collection = "notifications"
    records = _owned_records(db, org_id, collection, user.id)
    if records or not seed:
        return [_notification_dict(record) for record in records]

    # Seed at most two real-data-derived notices, with deterministic ids so the
    # operation is idempotent even if two screens load at once.
    now = datetime.now(timezone.utc)
    tokens = _owned_tokens(db, org_id, user.id)
    seeds: list[dict] = []
    for token in tokens:
        expiry = _as_datetime(token.valid_until)
        if expiry <= now + timedelta(days=7):
            expired = expiry <= now or str(token.status).lower() == "expired"
            seeds.append(
                {
                    "record_id": f"{user.id}-expiry-{token.id}",
                    "title": "Allocation expired" if expired else "Allocation expiring soon",
                    "message": (
                        f"Your {token.token_uid} allocation "
                        f"{'has expired' if expired else 'expires'} on {iso_utc(expiry)}."
                    ),
                    "type": "warning" if expired else "reminder",
                }
            )
            break
    for token in tokens:
        allocated = to_paise(token.initial_amount)
        remaining = to_paise(token.remaining)
        if allocated > 0 and remaining * 5 < allocated and str(token.status).lower() == "active":
            seeds.append(
                {
                    "record_id": f"{user.id}-balance-{token.id}",
                    "title": "Allocation balance is low",
                    "message": f"Only {remaining} paise remain in allocation {token.token_uid}.",
                    "type": "warning",
                }
            )
            break
    if not seeds:
        balance = _balances(tokens)
        seeds.append(
            {
                "record_id": f"{user.id}-wallet-summary",
                "title": "Corporate wallet is ready",
                "message": f"Available balance: {balance['available_balance_paise']} paise across {len(tokens)} allocation(s).",
                "type": "info",
            }
        )
    changed = False
    for seed in seeds:
        record_id = seed.pop("record_id")
        if get_record(db, org_id, collection, record_id) is not None:
            continue
        put_record(
            db,
            org_id,
            collection,
            record_id,
            {
                "owner_id": str(user.id),
                "title": seed["title"],
                "message": seed["message"],
                "type": seed["type"],
                "read": 0,
                "created_at": iso_utc(now),
            },
        )
        audit(db, user, "employee.notification.seeded", "notification", record_id, {"type": seed["type"]})
        changed = True
    if changed:
        db.commit()
    records = _owned_records(db, org_id, collection, user.id)
    return [_notification_dict(record) for record in records]


def _profile_dict(
    db: Session, org_id: int, user: User, tokens: list[Token], extras: dict | None = None
) -> dict:
    extras = extras or get_record(db, org_id, "employee_profiles", string_id(user.id)) or {}
    organization = db.get(Organization, org_id)
    profile: dict[str, Any] = {
        "id": string_id(user.id),
        "employee_id": string_id(user.id),
        "name": user.full_name,
        "email": user.email,
        "status": "active" if user.is_active else "inactive",
        "corporate_allowance_paise": _balances(tokens)["total_allocated_paise"],
        "corporate_spent_paise": _balances(tokens)["total_spent_paise"],
        "company_name": organization.name if organization else "",
    }
    for field in EDITABLE_PROFILE_FIELDS:
        profile[field] = string_id(extras.get(field))
    return profile


def _qr_status(reason: str) -> str:
    text = reason.lower()
    if "expired" in text or "validity" in text or "outside the policy" in text:
        return "POLICY_EXPIRED"
    if "per-transaction limit" in text or "exceeds the per" in text:
        return "LIMIT_EXCEEDED"
    if any(word in text for word in ("insufficient", "remaining balance", "budget", "allocation")):
        return "INSUFFICIENT_BALANCE"
    return "UNAUTHORIZED_MERCHANT"


def _merchant_is_payable_readonly(merchant: Merchant) -> bool:
    """Same conservative checks as the gateway, without its account backfill write."""
    return bool(
        merchant.is_active
        and merchant.company_approval == "APPROVED"
        and merchant.verification_status == "VERIFIED"
        and merchant.verified
        and (merchant.receiving_account or "").strip()
    )


def _evaluation_inputs(
    policy: Policy, token: Token, merchant: Merchant, user: User, amount_paise: int
) -> tuple[dict, dict, dict]:
    config = policy.config or {}
    beneficiary = numeric_id(
        config.get("beneficiary_id")
        or (config.get("beneficiary_ids") or [None])[0]
        or user.id
    )
    per_tx_paise = _config_paise(config, "max_transaction", "per_payment_cap")
    budget_paise = _config_paise(config, "budget_remaining", "budget")
    policy_input = {
        "beneficiary_id": beneficiary,
        "merchant_ids": [str(code) for code in (config.get("merchant_ids") or [])],
        "allowed_mcc": [str(mcc) for mcc in (config.get("allowed_mcc") or [])],
        "valid_from": _as_datetime(config.get("valid_from"), policy.created_at),
        "valid_until": _as_datetime(config.get("valid_until"), token.valid_until),
        "max_transaction": (
            Decimal(per_tx_paise) / Decimal(100) if per_tx_paise > 0 else token.remaining
        ),
        "budget_remaining": (
            Decimal(budget_paise) / Decimal(100) if budget_paise > 0 else token.remaining
        ),
        "milestone_required": bool(config.get("milestone_required") or config.get("events_required")),
    }
    request_input = {
        "beneficiary_id": user.id,
        "merchant_id": merchant.merchant_code,
        "mcc": merchant.mcc or "",
        "amount": Decimal(amount_paise) / Decimal(100),
        "now": datetime.now(timezone.utc),
        "milestone_approved": False,
    }
    token_input = {
        "owner_id": token.owner_id,
        "status": token.status,
        "remaining": token.remaining,
        "valid_until": _as_datetime(token.valid_until),
    }
    return policy_input, request_input, token_input


# --------------------------------------------------------------------------- #
# Overview, policies and wallet
# --------------------------------------------------------------------------- #


@router.get("/api/employee/overview")
@limiter.limit("60/minute")
def employee_overview(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    """Employee dashboard: metrics, wallet, policies, activity and notices."""
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    balances = _balances(tokens)
    tokens_by_id, policies_by_id = _context_maps(db, org_id, tokens)
    transactions = _owned_transactions(db, org_id, user, tokens)
    active_tokens = [
        token for token in tokens
        if str(token.status) == "active"
        and _as_datetime(token.valid_until) > datetime.now(timezone.utc)
    ]
    expiries = [_as_datetime(token.valid_until) for token in active_tokens]
    policies = [
        _employee_policy(token, policies_by_id.get(token.policy_id), db, org_id)
        for token in active_tokens
    ]
    recent_transactions = [
        _transaction_dict(
            tx, db=db, org_id=org_id, user=user,
            tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
        )
        for tx in transactions[:5]
    ]
    recent_scans = [
        _scan_dict(
            tx, db=db, org_id=org_id, user=user,
            tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
        )
        for tx in transactions[:5]
    ]
    for record in _owned_records(db, org_id, "qr_scans", user.id)[:5]:
        recent_scans.append(_record_scan_dict(record))
    return {
        "metrics": {
            **balances,
            "active_policies_count": len(policies),
            "transactions_count": len(transactions),
        },
        "walletSummary": {
            **balances,
            "upcoming_expiry": iso_utc(min(expiries)) if expiries else None,
        },
        "activePolicies": policies,
        "recentTransactions": recent_transactions,
        "recentScans": recent_scans[:5],
        "notifications": _notifications(db, user, org_id)[:5],
    }


@router.post("/api/employee/policies/evaluate-expirations")
@limiter.limit("60/minute")
def evaluate_policy_expirations(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    """Report expired allocations read-only; never reclaim or mutate a token."""
    org_id = org_scope(user)
    now = datetime.now(timezone.utc)
    _, policies_by_id = _context_maps(db, org_id, _owned_tokens(db, org_id, user.id))
    expired: list[dict] = []
    for token in _owned_tokens(db, org_id, user.id):
        expiry = _as_datetime(token.valid_until)
        if expiry > now and str(token.status).lower() != "expired":
            continue
        policy = policies_by_id.get(token.policy_id)
        config = policy.config or {} if policy else {}
        policy_expiry = _as_datetime(config.get("valid_until"), expiry)
        expired.append(
            {
                "id": string_id(token.id),
                "token_uid": token.token_uid,
                "policy_id": string_id(token.policy_id),
                "policy_name": policy.name if policy else "Allocation policy",
                "expired": True,
                "status": string_id(token.status),
                "expiry_date": iso_utc(policy_expiry) or iso_utc(expiry) or "",
                "remaining_paise": to_paise(token.remaining),
                "returned_paise": 0,
                "reason": "Allocation validity has elapsed (reported only; no reclaim performed).",
            }
        )
    return {"success": True, "expiredPolicies": expired}


@router.get("/api/employee/policies")
@limiter.limit("60/minute")
def employee_policies(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    _, policies_by_id = _context_maps(db, org_id, tokens)
    return {
        "policies": [
            _employee_policy(token, policies_by_id.get(token.policy_id), db, org_id)
            for token in tokens
        ]
    }


@router.get("/api/employee/policies/{policy_id}")
@limiter.limit("60/minute")
def employee_policy_detail(policy_id: str, request: Request, db: DbSession, user: EmployeeUser) -> dict:
    """A policy id here is the employee's allocation id (a string token id)."""
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    token = next((item for item in tokens if string_id(item.id) == policy_id), None)
    if token is None:
        numeric = numeric_id(policy_id)
        token = next((item for item in tokens if item.policy_id == numeric), None)
    if token is None:
        raise not_found("Allocation was not found for this employee.")
    policy = db.scalar(
        select(Policy).where(
            Policy.id == token.policy_id, Policy.organization_id == org_id
        )
    )
    policy_row = _employee_policy(token, policy, db, org_id)
    transactions = _owned_transactions(db, org_id, user, tokens)
    tokens_by_id, policies_by_id = _context_maps(db, org_id, tokens)
    own_transactions = [
        _transaction_dict(
            tx, db=db, org_id=org_id, user=user,
            tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
        )
        for tx in transactions
        if tx.token_id == token.id
    ]
    events = list(
        db.scalars(
            select(AuditEvent)
            .where(AuditEvent.organization_id == org_id)
            .order_by(AuditEvent.id.desc())
            .limit(50)
        ).all()
    )
    keys = {string_id(token.id), token.token_uid, string_id(policy.id) if policy else ""}
    timeline: list[dict] = []
    for event in events:
        details = event.details or {}
        if (
            string_id(event.object_id) not in keys
            and numeric_id(details.get("owner_id")) != user.id
            and numeric_id(details.get("employee_id")) != user.id
            and numeric_id(details.get("target_id")) != user.id
        ):
            continue
        actor = db.get(User, event.actor_id) if event.actor_id else None
        timeline.append(
            {
                "id": string_id(event.id),
                "event": string_id(event.action),
                "actor": actor.full_name if actor else "System",
                "comments": string_id(details.get("message") or details.get("description") or details.get("reason")),
                "created_at": iso_utc(event.created_at) or "",
            }
        )
        if len(timeline) >= 10:
            break
    return {
        "policy": policy_row,
        "merchants": policy_row["allowed_merchants"],
        "timeline": timeline,
        "transactions": own_transactions,
    }


@router.get("/api/employee/wallet")
@limiter.limit("60/minute")
def employee_wallet(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    balances = _balances(tokens)
    _, policies_by_id = _context_maps(db, org_id, tokens)
    policies: list[dict] = []
    for token in tokens:
        policy_row = _employee_policy(token, policies_by_id.get(token.policy_id), db, org_id)
        allocated = policy_row["allocated_amount_paise"]
        used = policy_row["used_amount_paise"]
        policies.append(
            {
                "id": policy_row["id"],
                "policy_name": policy_row["policy_name"],
                "policy_type": policy_row["policy_type"],
                "expiry_date": policy_row["expiry_date"],
                "status": policy_row["status"],
                "allocated_paise": allocated,
                "used_paise": used,
                "remaining_paise": max(0, allocated - used),
                "daily_spending_limit_paise": policy_row["daily_spending_limit_paise"],
                "per_tx_limit_paise": policy_row["per_tx_limit_paise"],
            }
        )
    transactions = _owned_transactions(db, org_id, user, tokens)
    return {
        "balance": balances,
        "policies": policies,
        "ledger": [_ledger_dict(tx) for tx in transactions],
    }


# --------------------------------------------------------------------------- #
# QR: validation is read-only; payment execution is blocked here
# --------------------------------------------------------------------------- #


@router.post("/api/employee/qr/validate")
@limiter.limit("60/minute")
def validate_qr(payload: QRValidateInput, request: Request, db: DbSession, user: EmployeeUser) -> dict:
    """Resolve the merchant, then dry-run the employee's own allocations.

    No ledger rows, records, balances, exceptions or escrow state are written.
    """
    org_id = org_scope(user)
    amount_paise = payload.amount_paise or 0
    scan_id = uuid.uuid4().hex[:12]
    try:
        code = code_from_scan(payload.qr_payload)
    except ValueError:
        return {
            "authorized": False,
            "status": "INVALID_QR",
            "reason": "QR payload is not a platform-issued merchant code or signed QR.",
            "scan_id": scan_id,
            "amount_paise": amount_paise,
        }

    merchant = _merchant_by_code(db, org_id, code)
    if merchant is None and "@" in code:
        merchant = db.scalar(
            select(Merchant).where(
                Merchant.organization_id == org_id,
                func.lower(Merchant.upi_vpa) == code.lower(),
            )
        )
    if merchant is None:
        return {
            "authorized": False,
            "status": "UNAUTHORIZED_MERCHANT",
            "reason": "Merchant is not registered for this organization.",
            "scan_id": scan_id,
            "merchant": {
                "id": "",
                "merchant_name": code,
                "merchant_code": code,
                "category": "other",
            },
            "amount_paise": amount_paise,
        }
    merchant_row = {
        "id": string_id(merchant.id),
        "merchant_name": merchant.name,
        "merchant_code": merchant.merchant_code,
        "category": merchant.category,
    }

    # No amount supplied: still dry-run with the minimum charge so authorization
    # rules can be reported, but leave the UI's amount field empty.
    evaluation_paise = amount_paise or 1
    tokens = _owned_tokens(db, org_id, user.id)
    _, policies_by_id = _context_maps(db, org_id, tokens)
    first_reason = "No active allocation is available for this employee."
    chosen: tuple[Token, Policy | None, dict, str | None] | None = None
    for token in tokens:
        if str(token.status).lower() != "active" or to_paise(token.remaining) <= 0:
            continue
        policy = policies_by_id.get(token.policy_id)
        if policy is None or str(policy.status).lower() != "active":
            continue
        if not _merchant_is_payable_readonly(merchant):
            first_reason = "Merchant is not verified or approved for corporate payments."
            break
        policy_input, request_input, token_input = _evaluation_inputs(
            policy, token, merchant, user, evaluation_paise
        )
        reason = evaluate_payment(policy_input, request_input, token_input)
        if reason is None:
            chosen = (token, policy, policy_input, None)
            break
        if first_reason.startswith("No active allocation"):
            first_reason = reason
    result_policy: dict = {}
    limits = {"per_tx_limit_paise": 0, "daily_spending_limit_paise": 0}
    if chosen is None:
        # Prefer a policy view even on denial so the UI can explain the decision.
        for token in tokens:
            policy = policies_by_id.get(token.policy_id)
            if policy is not None:
                result_policy = _employee_policy(token, policy, db, org_id)
                limits = {
                    "per_tx_limit_paise": result_policy["per_tx_limit_paise"],
                    "daily_spending_limit_paise": result_policy["daily_spending_limit_paise"],
                }
                break
        available = max((to_paise(token.remaining) for token in tokens), default=0)
        return {
            "authorized": False,
            "status": _qr_status(first_reason),
            "reason": first_reason,
            "scan_id": scan_id,
            "merchant": merchant_row,
            "policy": result_policy,
            "available_balance_paise": available,
            "amount_paise": amount_paise,
            "limits": limits,
        }

    token, policy, policy_input, _reason = chosen
    result_policy = _employee_policy(token, policy, db, org_id)
    return {
        "authorized": True,
        "status": "AUTHORIZED",
        "reason": "",
        "scan_id": scan_id,
        "merchant": merchant_row,
        "policy": result_policy,
        "available_balance_paise": to_paise(token.remaining),
        "amount_paise": amount_paise,
        "limits": {
            "per_tx_limit_paise": result_policy["per_tx_limit_paise"],
            "daily_spending_limit_paise": result_policy["daily_spending_limit_paise"],
        },
    }


@router.post("/api/employee/qr/pay")
@limiter.limit("60/minute")
def pay_qr(payload: QRPayInput, request: Request, db: DbSession, user: EmployeeUser) -> None:
    """Always 501: the real programmable e₹ gateway owns payment execution."""
    org_id = org_scope(user)
    audit(
        db,
        user,
        "employee.qr_pay.blocked_adapter",
        "payment",
        payload.policy_id,
        {
            "status": "blocked_adapter",
            "merchant_code": payload.merchant_code,
            "amount_paise": payload.amount_paise,
            "scan_id": payload.scan_id or "",
        },
    )
    db.commit()
    raise HTTPException(status_code=501, detail=QR_PAY_BLOCKED_DETAIL)


# --------------------------------------------------------------------------- #
# Transactions and spending analysis
# --------------------------------------------------------------------------- #


@router.get("/api/employee/transactions")
@limiter.limit("60/minute")
def employee_transactions(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    tokens_by_id, policies_by_id = _context_maps(db, org_id, tokens)
    transactions = _owned_transactions(db, org_id, user, tokens)
    return {
        "transactions": [
            _transaction_dict(
                tx, db=db, org_id=org_id, user=user,
                tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
            )
            for tx in transactions
        ]
    }


@router.get("/api/employee/transactions/{tx_id}/receipt")
@limiter.limit("60/minute")
def employee_transaction_receipt(tx_id: str, request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    tx = db.get(LedgerTransaction, numeric_id(tx_id) or -1)
    if tx is None or tx.organization_id != org_id or tx not in _owned_transactions(db, org_id, user, tokens):
        raise not_found("Transaction was not found for this employee.")
    tokens_by_id, policies_by_id = _context_maps(db, org_id, tokens)
    row = _transaction_dict(
        tx, db=db, org_id=org_id, user=user,
        tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
    )
    return {
        "receipt": {
            "receipt_number": row["receipt_number"],
            "transaction_id": row["id"],
            "employee_id": row["employee_id"],
            "policy_id": row["policy_id"],
            "policy_name": row["policy_name"],
            "merchant_name": row["merchant_name"],
            "merchant_code": row["merchant_code"],
            "category": row["category"],
            "payment_method": row["payment_method"],
            "date": row["created_at"],
            "amount_paise": row["amount_paise"],
            "status": row["status"],
            "reference_note": row["reference_note"],
            "idempotency_key": row["idempotency_key"],
            "record_hash": string_id(tx.record_hash),
            "immutable": True,
            "simulated": True,
        }
    }


@router.get("/api/employee/spending-analysis")
@limiter.limit("60/minute")
def employee_spending_analysis(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    tokens_by_id, policies_by_id = _context_maps(db, org_id, tokens)
    rows = [
        _transaction_dict(
            tx, db=db, org_id=org_id, user=user,
            tokens_by_id=tokens_by_id, policies_by_id=policies_by_id,
        )
        for tx in _owned_transactions(db, org_id, user, tokens)
        if tx.status == "settled" and tx.kind in {"payment", "escrow_release"}
    ]
    categories: dict[str, dict] = {}
    policies: dict[str, dict] = {}
    merchants: dict[str, dict] = {}
    months: dict[str, dict] = {}
    total = 0
    for row in rows:
        amount = row["amount_paise"]
        total += amount
        category = row["category"] or "other"
        category_item = categories.setdefault(category, {"category": category, "total_paise": 0, "tx_count": 0})
        category_item["total_paise"] += amount
        category_item["tx_count"] += 1
        policy_item = policies.setdefault(
            row["policy_id"],
            {"policy_id": row["policy_id"], "policy_name": row["policy_name"], "total_paise": 0, "tx_count": 0},
        )
        policy_item["total_paise"] += amount
        policy_item["tx_count"] += 1
        merchant_key = row["merchant_code"] or row["merchant_name"]
        merchant_item = merchants.setdefault(
            merchant_key,
            {
                "merchant_name": row["merchant_name"],
                "category": category,
                "total_paise": 0,
                "visit_count": 0,
            },
        )
        merchant_item["total_paise"] += amount
        merchant_item["visit_count"] += 1
        month = row["created_at"][:7]
        month_item = months.setdefault(month, {"month": month, "total_paise": 0, "tx_count": 0})
        month_item["total_paise"] += amount
        month_item["tx_count"] += 1
    return {
        "categoryBreakdown": sorted(categories.values(), key=lambda item: -item["total_paise"]),
        "policyBreakdown": sorted(policies.values(), key=lambda item: -item["total_paise"]),
        "topMerchants": sorted(merchants.values(), key=lambda item: -item["total_paise"])[:10],
        "monthlyTrends": sorted(months.values(), key=lambda item: item["month"]),
        "totalSpentPaise": total,
    }


# --------------------------------------------------------------------------- #
# Notifications and profile
# --------------------------------------------------------------------------- #


@router.get("/api/employee/notifications")
@limiter.limit("60/minute")
def employee_notifications(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    return {"notifications": _notifications(db, user, org_scope(user))}


@router.post("/api/employee/notifications/read-all")
@limiter.limit("60/minute")
def mark_all_notifications_read(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    records = _owned_records(db, org_id, "notifications", user.id)
    changed = 0
    for record in records:
        if record.get("read") in (1, True, "1"):
            continue
        updated = dict(record)
        updated["read"] = 1
        put_record(db, org_id, "notifications", string_id(record.get("id")), updated)
        changed += 1
    if changed:
        audit(db, user, "employee.notification.read_all", "notification", string_id(user.id), {"count": changed})
        db.commit()
    return {"success": True}


@router.patch("/api/employee/notifications/{notification_id}/read")
@limiter.limit("60/minute")
def mark_notification_read(notification_id: str, request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    record = get_record(db, org_id, "notifications", notification_id)
    if record is None or string_id(record.get("owner_id")) != string_id(user.id):
        raise not_found("Notification was not found for this employee.")
    updated = dict(record)
    updated["read"] = 1
    put_record(db, org_id, "notifications", notification_id, updated)
    audit(db, user, "employee.notification.read", "notification", notification_id)
    db.commit()
    return {"success": True}


@router.get("/api/employee/profile")
@limiter.limit("60/minute")
def employee_profile(request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    tokens = _owned_tokens(db, org_id, user.id)
    return {"profile": _profile_dict(db, org_id, user, tokens)}


@router.put("/api/employee/profile")
@limiter.limit("60/minute")
def update_employee_profile(data: ProfileUpdateInput, request: Request, db: DbSession, user: EmployeeUser) -> dict:
    org_id = org_scope(user)
    changes = data.model_dump(exclude_unset=True)
    extras = get_record(db, org_id, "employee_profiles", string_id(user.id)) or {}
    updated = {key: value for key, value in extras.items() if key != "id"}
    updated["owner_id"] = string_id(user.id)
    updated.update(changes)  # Only whitelisted fields can reach this point.
    put_record(db, org_id, "employee_profiles", string_id(user.id), updated)
    audit(db, user, "employee.profile.updated", "employee_profile", string_id(user.id), {"fields": sorted(changes)})
    db.commit()
    tokens = _owned_tokens(db, org_id, user.id)
    return {
        "success": True,
        "profile": _profile_dict(db, org_id, user, tokens, updated),
        "message": "Profile updated.",
    }


__all__ = ["router", "QR_PAY_BLOCKED_DETAIL"]
