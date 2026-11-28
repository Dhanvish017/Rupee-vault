"""Role workspaces for organization admin, employee, finance, and vendor.

Super admin keeps the platform pages. These payloads reshape the existing
ledger, policies, and people so the other dashboards match the middleware.
"""

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.insurance import workspace_insurance
from app.ledger import verify_ledger
from app.finance_services import finance_services_summary, finance_workspace
from app.models import (
    AuditEvent,
    Invoice,
    LedgerTransaction,
    Merchant,
    Organization,
    PaymentException,
    PlatformSetting,
    Policy,
    Token,
    User,
)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _money(value: Decimal | str | None) -> str:
    return format(Decimal(str(value or "0")), ".2f")


def _people(db: Session, org_id: int) -> list[dict]:
    from app.immutable_accounts import is_immutable_account

    rows = db.scalars(
        select(User).where(
            User.organization_id == org_id,
            User.role.in_(("employee", "vendor", "finance", "org_admin")),
        ).order_by(User.full_name)
    ).all()
    return [
        {
            "id": person.id,
            "name": person.full_name,
            "email": person.email,
            "role": person.role,
            "status": "Active" if person.is_active else "Disabled",
            "created_at": _iso(person.created_at),
            "credentials_immutable": is_immutable_account(person),
        }
        for person in rows
    ]


def _merchants(db: Session, org_id: int) -> list[dict]:
    from app.merchant_registry import serialize_merchant

    return [
        serialize_merchant(merchant)
        for merchant in db.scalars(
            select(Merchant).where(Merchant.organization_id == org_id).order_by(Merchant.name)
        ).all()
    ]


# def _policies(db: Session, org_id: int) -> list[dict]:
#     people = {person.id: person.full_name for person in db.scalars(select(User).where(User.organization_id == org_id)).all()}
#     rows = []
#     for policy in db.scalars(select(Policy).where(Policy.organization_id == org_id).order_by(Policy.id.desc())).all():
#         config = policy.config or {}
#         rows.append({
#             "id": policy.id,
#             "name": policy.name,
#             "status": policy.status,

#             # "finance_review_reason": config.get("finance_review_reason"),
#             # "finance_reviewed_at": config.get("finance_reviewed_at"),

#             "beneficiary_id": config.get("beneficiary_id"),
#             "beneficiary": people.get(config.get("beneficiary_id"), "—"),
#             "budget": _money(config.get("budget")),
#             "budget_remaining": _money(config.get("budget_remaining")),
#             "max_transaction": _money(config.get("max_transaction")),
#             "merchant_ids": config.get("merchant_ids") or [],
#             "allowed_mcc": config.get("allowed_mcc") or [],
#             "valid_from": config.get("valid_from"),
#             "valid_until": config.get("valid_until"),
#             "milestone_required": bool(config.get("milestone_required")),

#             "finance_review_reason": config.get("finance_review_reason"),
#             "finance_reviewed_at": config.get("finance_reviewed_at"),
            
#              # --- added for Budgets & policies screen ---
#             "beneficiary_ids": config.get("beneficiary_ids")
#                 or ([config["beneficiary_id"]] if config.get("beneficiary_id") else []),
#             "blocked_merchant_ids": config.get("blocked_merchant_ids") or [],
#             "total_per_employee_cap": _money(config.get("total_per_employee_cap") or config.get("budget")),
#             "timezone": config.get("timezone") or "Asia/Kolkata",
#             "weekly_window": config.get("weekly_window"),
#             # "auto_return_on_expiry": bool(config.get("auto_return_on_expiry",
#             "total_per_employee_cap": _money(config.get("total_per_employee_cap") or config.get("budget")),
#             "timezone": config.get("timezone") or "Asia/Kolkata",
#             "weekly_window": config.get("weekly_window"),
#             "auto_return_on_expiry": bool(config.get("auto_return_on_expiry", False)),
#         })
#         })
#     return rows


def _policies(db: Session, org_id: int) -> list[dict]:
    people = {
        person.id: person.full_name
        for person in db.scalars(
            select(User).where(User.organization_id == org_id)
        ).all()
    }

    rows = []

    for policy in db.scalars(
        select(Policy)
        .where(Policy.organization_id == org_id)
        .order_by(Policy.id.desc())
    ).all():

        config = policy.config or {}

        rows.append({
            "id": policy.id,
            "name": policy.name,
            "status": policy.status,

            # Finance review details
            "finance_review_reason": config.get("finance_review_reason"),
            "finance_reviewed_at": config.get("finance_reviewed_at"),

            # Basic policy details
            "beneficiary_id": config.get("beneficiary_id"),
            "beneficiary": people.get(
                config.get("beneficiary_id"), "—"
            ),
            "budget": _money(config.get("budget")),
            "budget_remaining": _money(config.get("budget_remaining")),
            "max_transaction": _money(config.get("max_transaction")),
            "merchant_ids": config.get("merchant_ids") or [],
            "allowed_mcc": config.get("allowed_mcc") or [],
            "valid_from": config.get("valid_from"),
            "valid_until": config.get("valid_until"),
            "milestone_required": bool(
                config.get("milestone_required")
            ),

            # Budgets & Policies screen
            "beneficiary_ids": config.get("beneficiary_ids")
                or (
                    [config["beneficiary_id"]]
                    if config.get("beneficiary_id")
                    else []
                ),
            "blocked_merchant_ids": config.get("blocked_merchant_ids") or [],
            "total_per_employee_cap": _money(
                config.get("total_per_employee_cap")
                or config.get("budget")
            ),
            "timezone": config.get("timezone") or "Asia/Kolkata",
            "weekly_window": config.get("weekly_window"),
            "auto_return_on_expiry": bool(
                config.get("auto_return_on_expiry", False)
            ),
        })

    return rows


def _tokens(db: Session, org_id: int, owner_id: int | None = None) -> list[dict]:
    query = select(Token).where(Token.organization_id == org_id).order_by(Token.id.desc())
    if owner_id is not None:
        query = query.where(Token.owner_id == owner_id)
    people = {person.id: person.full_name for person in db.scalars(select(User).where(User.organization_id == org_id)).all()}
    policies = {policy.id: policy for policy in db.scalars(select(Policy).where(Policy.organization_id == org_id)).all()}
    rows = []
    for token in db.scalars(query).all():
        policy = policies.get(token.policy_id)
        rows.append({
            "token_uid": token.token_uid,
            "owner_id": token.owner_id,
            "owner": people.get(token.owner_id, "—"),
            "policy_id": token.policy_id,
            "policy": policy.name if policy else "Allocation",
            "merchant_ids": (policy.config or {}).get("merchant_ids", []) if policy else [],
            "allowed_mcc": (policy.config or {}).get("allowed_mcc", []) if policy else [],
            "max_transaction": _money((policy.config or {}).get("max_transaction")) if policy else "0.00",
            "initial_amount": _money(token.initial_amount),
            "remaining": _money(token.remaining),
            "status": token.status,
            "valid_until": _iso(token.valid_until),
        })
    return rows


def _transactions(db: Session, org_id: int, actor_id: int | None = None, token_ids: list[int] | None = None) -> list[dict]:
    query = select(LedgerTransaction).where(LedgerTransaction.organization_id == org_id).order_by(LedgerTransaction.id.desc()).limit(100)
    rows = db.scalars(query).all()
    if actor_id is not None or token_ids is not None:
        owned = set(token_ids or [])
        rows = [tx for tx in rows if tx.actor_id == actor_id or (tx.token_id in owned)]
    return [
        {
            "id": tx.id,
            "kind": tx.kind,
            "amount": _money(tx.amount),
            "from_account": tx.from_account,
            "to_account": tx.to_account,
            "status": tx.status,
            "reason": tx.reason,
            "created_at": _iso(tx.created_at),
        }
        for tx in rows
    ]


def _audit(db: Session, org_id: int) -> list[dict]:
    rows = db.scalars(
        select(AuditEvent).where(AuditEvent.organization_id == org_id).order_by(AuditEvent.id.desc()).limit(80)
    ).all()
    names = {person.id: person.full_name for person in db.scalars(select(User)).all()}
    return [
        {
            "id": row.id,
            "action": row.action,
            "actor": names.get(row.actor_id, "System"),
            "object_type": row.object_type,
            "object_id": row.object_id,
            "created_at": _iso(row.created_at),
        }
        for row in rows
    ]


def _merchant_history(db: Session, org_id: int) -> list[dict]:
    rows = db.scalars(
        select(AuditEvent)
        .where(
            AuditEvent.organization_id == org_id,
            AuditEvent.object_type == "merchant",
            AuditEvent.action.in_(("merchant.approve", "merchant.decline")),
        )
        .order_by(AuditEvent.id.desc())
    ).all()
    merchant_ids = {int(row.object_id) for row in rows if row.object_id.isdigit()}
    merchants = {
        merchant.id: merchant
        for merchant in db.scalars(select(Merchant).where(Merchant.id.in_(merchant_ids))).all()
    } if merchant_ids else {}
    actor_ids = {row.actor_id for row in rows if row.actor_id is not None}
    actors = {
        person.id: person.full_name
        for person in db.scalars(select(User).where(User.id.in_(actor_ids))).all()
    } if actor_ids else {}
    return [
        {
            "id": row.id,
            "merchant_name": merchants.get(int(row.object_id)).name if row.object_id.isdigit() and int(row.object_id) in merchants else "Merchant",
            "merchant_code": merchants.get(int(row.object_id)).merchant_code if row.object_id.isdigit() and int(row.object_id) in merchants else row.object_id,
            "decision": "Approved" if row.action == "merchant.approve" else "Declined",
            "actor": actors.get(row.actor_id, "System"),
            "created_at": _iso(row.created_at),
        }
        for row in rows
    ]


def _invoices(db: Session, org_id: int, vendor_id: int | None = None) -> list[dict]:
    query = select(Invoice).where(Invoice.organization_id == org_id).order_by(Invoice.id.desc())
    if vendor_id is not None:
        query = query.where(Invoice.vendor_id == vendor_id)
    return [
        {
            "id": invoice.id,
            "number": invoice.invoice_number,
            "amount": _money(invoice.amount),
            "milestone": invoice.milestone,
            "evidence": invoice.evidence,
            "status": invoice.status,
            "milestone_approved": invoice.milestone_approved,
            "created_at": _iso(invoice.created_at),
        }
        for invoice in db.scalars(query).all()
    ]


def _exceptions(db: Session, org_id: int) -> list[dict]:
    rows = db.scalars(
        select(PaymentException).where(PaymentException.organization_id == org_id).order_by(PaymentException.id.desc())
    ).all()
    result = []
    for item in rows:
        tx = db.get(LedgerTransaction, item.transaction_id)
        result.append({
            "id": item.id,
            "status": item.status,
            "justification": item.justification,
            "decision_reason": item.decision_reason,
            "amount": _money(tx.amount) if tx else "0.00",
            "reason": tx.reason if tx else None,
            "to_account": tx.to_account if tx else "",
        })
    return result


def _payable_merchants(db: Session, org_id: int, active_tokens: list[dict]) -> list[dict]:
    allowed = {code for token in active_tokens for code in token["merchant_ids"]}
    allowed_mcc = {mcc for token in active_tokens for mcc in token.get("allowed_mcc") or []}
    rows = []
    for merchant in _merchants(db, org_id):
        if not merchant.get("payable"):
            continue
        if merchant["code"] not in allowed:
            continue
        if allowed_mcc and merchant.get("mcc") and merchant["mcc"] not in allowed_mcc:
            continue
        rows.append(merchant)
    return rows


def _treasury_balance(db: Session) -> str:
    setting = db.scalar(select(PlatformSetting).where(PlatformSetting.key == "treasury_balance"))
    if setting is None:
        return "0.00"
    return _money(setting.value.get("value"))


def workspace_for(db: Session, user: User) -> dict:
    org = db.get(Organization, user.organization_id) if user.organization_id is not None else None
    org_id = user.organization_id
    base = {
        "id": user.id,
        "role": user.role,
        "name": user.full_name,
        "email": user.email,
        "organization": org.name if org else None,
    }
    if org_id is None:
        return base
    if user.role == "employee":
        tokens = _tokens(db, org_id, user.id)
        token_rows = db.scalars(select(Token).where(Token.owner_id == user.id, Token.organization_id == org_id)).all()
        active = [token for token in tokens if token["status"] == "active"]
        spendable = sum((Decimal(token["remaining"]) for token in active), Decimal("0"))
        balance = sum((Decimal(token["remaining"]) for token in tokens), Decimal("0"))
        return {
            **base,
            "wallet": {"balance": _money(balance), "spendable": _money(spendable), "allocations": tokens},
            "merchants": _payable_merchants(db, org_id, active),
            "payments": [tx for tx in _transactions(db, org_id, user.id, [token.id for token in token_rows]) if tx["kind"] in {"payment", "payment_attempt", "escrow_release"}],
            "insurance": workspace_insurance(db, org_id, user),
        }
    if user.role == "vendor":
        tokens = _tokens(db, org_id, user.id)
        from app.merchant_codes import qr_payload
        from app.merchant_registry import serialize_merchant

        vendor_merchant = db.scalar(select(Merchant).where(
            Merchant.organization_id == org_id,
            Merchant.merchant_code == f"VEND-{user.id}",
        ))
        recipient_accounts = [f"vendor:{user.id}"]
        if vendor_merchant is not None:
            recipient_accounts.append(f"merchant:{vendor_merchant.merchant_code}")
        payment_transactions = db.scalars(
            select(LedgerTransaction)
            .where(
                LedgerTransaction.organization_id == org_id,
                LedgerTransaction.to_account.in_(recipient_accounts),
                LedgerTransaction.kind.in_(("escrow_release", "payment")),
                LedgerTransaction.status == "settled",
            )
            .order_by(LedgerTransaction.id.desc())
        ).all()
        actor_ids = {tx.actor_id for tx in payment_transactions if tx.actor_id is not None}
        actors = {}
        if actor_ids:
            actors = {
                person.id: person
                for person in db.scalars(select(User).where(User.id.in_(actor_ids))).all()
            }
        vendor_payments = [
            {
                "id": tx.id,
                "kind": tx.kind,
                "amount": _money(tx.amount),
                "from_account": tx.from_account,
                "to_account": tx.to_account,
                "status": tx.status,
                "reason": tx.reason,
                "created_at": _iso(tx.created_at),
                "payer_name": actors[tx.actor_id].full_name if tx.actor_id in actors else (org.name if org else "Company"),
                "payer_id": actors[tx.actor_id].email if tx.actor_id in actors else "Company escrow",
                "description": tx.reason or ("Merchant payment" if tx.kind == "payment" else "Vendor escrow release"),
            }
            for tx in payment_transactions
        ]
        refund_transactions = db.scalars(
            select(LedgerTransaction).where(
                LedgerTransaction.organization_id == org_id,
                LedgerTransaction.from_account.in_(recipient_accounts),
                LedgerTransaction.kind == "refund",
                LedgerTransaction.status == "settled",
            )
        ).all()
        account_balance = sum((tx.amount for tx in payment_transactions), Decimal("0")) - sum(
            (tx.amount for tx in refund_transactions), Decimal("0")
        )
        serialized_vendor_merchant = serialize_merchant(vendor_merchant) if vendor_merchant else None
        if serialized_vendor_merchant and vendor_merchant:
            serialized_vendor_merchant["receiving_account"] = vendor_merchant.receiving_account
        return {
            **base,
            "allocations": tokens,
            "invoices": _invoices(db, org_id, user.id),
            "payments": vendor_payments,
            "balance": _money(sum((Decimal(token["remaining"]) for token in tokens if token["status"] == "active"), Decimal("0"))),
            "account_balance": _money(account_balance),
            "vendor_merchant": serialized_vendor_merchant,
            "vendor_qr_payload": qr_payload(vendor_merchant.merchant_code) if vendor_merchant else None,
        }
    people = _people(db, org_id)
    merchants = _merchants(db, org_id)
    policies = _policies(db, org_id)
    if user.role == "org_admin":
        check = verify_ledger(db, org_id)
        return {
            **base,
            "users": people,
            "merchants": merchants,
            "policies": policies,
            "transactions": _transactions(db, org_id),
            "audit": _audit(db, org_id),
            "ledger_valid": bool(check.get("valid")),
            "ledger_checked": check.get("checked", 0),
            "insurance": workspace_insurance(db, org_id, user),
            **finance_services_summary(db, org_id),
        }
    if user.role == "finance":
        return {
            **base,
            "treasury_balance": _treasury_balance(db),
            "users": [person for person in people if person["role"] in {"employee", "vendor"}],
            "policies": policies,
            "allocations": _tokens(db, org_id),
            "merchants": merchants,
            "merchant_history": _merchant_history(db, org_id),
            "exceptions": _exceptions(db, org_id),
            "invoices": _invoices(db, org_id),
            "transactions": _transactions(db, org_id),
            "insurance": workspace_insurance(db, org_id, user),
            **finance_workspace(db, org_id, user),
        }
    return base
