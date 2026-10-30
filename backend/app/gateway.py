"""Strict purpose-bound payment gateway.

Company money may only settle when every control passes. Wrong merchant or
category is a hard deny — Finance cannot override purpose restrictions.

Decision order:
1. Idempotency
2. Allocation + active policy version
3. Active employee + active organization
4. Beneficiary identity
5. Policy is expense (not vendor milestone) with non-empty allow-lists
6. Merchant registered, verified, on the allow-list, MCC matches policy
7. Amount within balance and per-transaction cap
8. Validity window
9. Approval threshold → Finance (amount only; purpose already cleared)
10. Lock, double-entry ledger + Ed25519 + audit → APPROVED

History is append-only / immutable.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.expiry import is_allocation_expired, reclaim_expired_token
from app.ledger import append_transaction
from app.merchant_registry import merchant_is_payable
from app.models import (
    AuditEvent,
    Merchant,
    Organization,
    PaymentException,
    PaymentIdempotency,
    Policy,
    Token,
    User,
)

# Purpose denials — never eligible for Finance override.
PURPOSE_CODES = frozenset({
    "WRONG_BENEFICIARY",
    "MERCHANT_UNKNOWN",
    "CATEGORY_NOT_ALLOWED",
    "PURPOSE_RESTRICTED",
    "ORG_SUSPENDED",
    "ACCOUNT_DISABLED",
})


@dataclass
class GatewayResult:
    http_status: int
    code: str
    message: str
    approved: bool = False
    pending: bool = False
    transaction_id: int | None = None
    policy_version: str | None = None
    receipt: dict | None = None

    def body(self, transaction: dict | None = None) -> dict:
        return {
            "code": self.code,
            "message": self.message,
            "approved": self.approved,
            "pending": self.pending,
            "policy_version": self.policy_version,
            "transaction": transaction,
            "receipt": self.receipt,
            "purpose_bound": True,
        }


def policy_version(policy: Policy) -> str:
    version = int((policy.config or {}).get("version", 1))
    digest = hashlib.sha256(
        json.dumps(policy.config or {}, sort_keys=True, default=str).encode()
    ).hexdigest()[:10]
    return f"policy-{policy.id}-v{version}-{digest}"


def _audit(db: Session, user: User, action: str, obj_type: str, obj_id: str, details: dict) -> None:
    db.add(
        AuditEvent(
            organization_id=user.organization_id,
            actor_id=user.id,
            action=action,
            object_type=obj_type,
            object_id=obj_id,
            details=details,
        )
    )


def _store_idempotency(
    db: Session,
    *,
    organization_id: int,
    user_id: int,
    idempotency_key: str,
    result: GatewayResult,
) -> None:
    db.add(
        PaymentIdempotency(
            organization_id=organization_id,
            user_id=user_id,
            idempotency_key=idempotency_key,
            http_status=result.http_status,
            code=result.code,
            response={
                "code": result.code,
                "message": result.message,
                "approved": result.approved,
                "pending": result.pending,
                "policy_version": result.policy_version,
                "transaction_id": result.transaction_id,
                "receipt": result.receipt,
                "purpose_bound": True,
            },
        )
    )


def lookup_idempotency(
    db: Session, organization_id: int, user_id: int, idempotency_key: str
) -> PaymentIdempotency | None:
    return db.scalar(
        select(PaymentIdempotency).where(
            PaymentIdempotency.organization_id == organization_id,
            PaymentIdempotency.user_id == user_id,
            PaymentIdempotency.idempotency_key == idempotency_key,
        )
    )


def _reject(
    db: Session,
    *,
    user: User,
    org_id: int,
    amount: Decimal,
    merchant_code: str,
    token: Token | None,
    idempotency_key: str,
    http_status: int,
    code: str,
    message: str,
    policy_version_value: str | None = None,
) -> GatewayResult:
    result = GatewayResult(
        http_status=http_status,
        code=code,
        message=message,
        policy_version=policy_version_value,
    )
    tx = append_transaction(
        db,
        org_id,
        "payment_attempt",
        amount,
        f"employee:{user.id}",
        f"merchant:{merchant_code}",
        "rejected",
        user.id,
        token,
        code,
    )
    result.transaction_id = tx.id
    _audit(db, user, "payment.gateway_rejected", "transaction", str(tx.id), {
        "code": code,
        "purpose_bound": code in PURPOSE_CODES,
        "merchant": merchant_code,
    })
    _store_idempotency(
        db,
        organization_id=org_id,
        user_id=user.id,
        idempotency_key=idempotency_key,
        result=result,
    )
    return result


def merchant_allowed_by_policy(config: dict, merchant: Merchant) -> bool:
    """Blocked merchants always fail; otherwise explicit ID OR allowed MCC (not both required)."""
    from app.rule_engine import merchant_where_allowed

    allowed, _code, _msg = merchant_where_allowed(config, merchant)
    return allowed


def run_payment_gateway(
    db: Session,
    *,
    user: User,
    token_uid: str,
    merchant_code: str,
    amount: Decimal,
    description: str,
    idempotency_key: str,
) -> GatewayResult:
    org_id = user.organization_id
    assert org_id is not None

    amount = Decimal(amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    merchant_code = merchant_code.strip()

    # 1) Idempotency
    prior = lookup_idempotency(db, org_id, user.id, idempotency_key)
    if prior is not None:
        stored = prior.response or {}
        return GatewayResult(
            http_status=prior.http_status,
            code=stored.get("code", prior.code),
            message=stored.get("message", "Previously processed request."),
            approved=bool(stored.get("approved")),
            pending=bool(stored.get("pending")),
            transaction_id=stored.get("transaction_id"),
            policy_version=stored.get("policy_version"),
            receipt=stored.get("receipt"),
        )

    # 2) Load active allocation + policy (row lock)
    token = db.scalar(
        select(Token)
        .where(Token.token_uid == token_uid, Token.organization_id == org_id)
        .with_for_update()
    )
    if token is None:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=None, idempotency_key=idempotency_key, http_status=404,
            code="ALLOCATION_NOT_FOUND",
            message="Active allocation was not found for this request.",
        )

    policy = db.scalar(
        select(Policy)
        .where(Policy.id == token.policy_id, Policy.organization_id == org_id)
        .with_for_update()
    )
    if policy is None or policy.status != "active":
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=404,
            code="ALLOCATION_NOT_FOUND",
            message="Allocation policy is missing or inactive.",
            policy_version_value=policy_version(policy) if policy else None,
        )

    version = policy_version(policy)
    config = policy.config or {}

    # 3) Active employee + active organization
    if user.role != "employee" or not user.is_active:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="ACCOUNT_DISABLED",
            message="Only an active employee can spend this allocation.",
            policy_version_value=version,
        )
    organization = db.get(Organization, org_id)
    if organization is None or organization.status != "active":
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="ORG_SUSPENDED",
            message="Organization is suspended; company funds cannot be spent.",
            policy_version_value=version,
        )

    # 4) Beneficiary identity
    beneficiary_id = int(config.get("beneficiary_id") or 0)
    if token.owner_id != user.id or beneficiary_id != user.id:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="WRONG_BENEFICIARY",
            message="Payer is not the designated beneficiary for this allocation.",
            policy_version_value=version,
        )

    # 5) Expense purpose only — vendor escrow / empty allow-lists cannot pay merchants
    allowed_merchants = [str(code) for code in (config.get("merchant_ids") or [])]
    allowed_mcc = [str(mcc) for mcc in (config.get("allowed_mcc") or [])]
    if config.get("milestone_required") or (not allowed_merchants and not allowed_mcc):
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="PURPOSE_RESTRICTED",
            message="This allocation is not an expense policy with approved merchants or categories.",
            policy_version_value=version,
        )

    # 6) Merchant registered, company-approved/active/verified, on purpose allow-list
    merchant = db.scalar(
        select(Merchant).where(
            Merchant.organization_id == org_id,
            Merchant.merchant_code == merchant_code,
        )
    )
    if merchant is None or not merchant_is_payable(merchant):
        detail = "Merchant is not registered for this organization."
        if merchant is not None:
            if merchant.company_approval == "SUSPENDED" or not merchant.is_active:
                detail = f"Merchant {merchant.name} ({merchant.merchant_code}) is suspended or inactive."
            elif merchant.verification_status == "PENDING_VERIFICATION" or merchant.company_approval == "PENDING":
                detail = f"Merchant {merchant.name} ({merchant.merchant_code}) is pending verification or company approval."
            else:
                detail = f"Merchant {merchant.name} ({merchant.merchant_code}) is not approved for payments."
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="MERCHANT_UNKNOWN",
            message=detail,
            policy_version_value=version,
        )
    if not merchant_allowed_by_policy(config, merchant):
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="CATEGORY_NOT_ALLOWED",
            message=(
                f"Company funds cannot be spent at {merchant.name} ({merchant.merchant_code}, "
                f"category {merchant.category}). Outside the approved purpose allow-list."
            ),
            policy_version_value=version,
        )

    # 7) Amount vs balance + per-transaction cap
    if amount <= 0:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="CAP_EXCEEDED",
            message="Payment amount must be greater than zero.",
            policy_version_value=version,
        )
    max_tx = Decimal(str(config.get("max_transaction", "0")))
    budget = Decimal(str(config.get("budget", "0")))
    spent = Decimal(str(config.get("spent", "0")))
    budget_remaining = budget - spent
    if amount > max_tx:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="CAP_EXCEEDED",
            message="Amount exceeds the per-transaction cap.",
            policy_version_value=version,
        )
    if amount > token.remaining or amount > budget_remaining:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="INSUFFICIENT_BALANCE",
            message="Amount exceeds the remaining allocation balance.",
            policy_version_value=version,
        )

    # 8) Validity window — expired unspent returns to the company wallet immediately
    now = datetime.now(timezone.utc)
    valid_from = datetime.fromisoformat(config["valid_from"])
    if valid_from.tzinfo is None:
        valid_from = valid_from.replace(tzinfo=timezone.utc)
    if now < valid_from:
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="ALLOCATION_EXPIRED",
            message="Allocation is not yet valid for spending.",
            policy_version_value=version,
        )
    if token.status != "active" or is_allocation_expired(token, policy, now=now):
        returned = reclaim_expired_token(db, token, policy, user.id, now=now)
        suffix = (
            f" Unspent ₹{format(returned, '.2f')} was returned to the company wallet."
            if returned > 0
            else " Any unspent balance was returned to the company wallet."
        )
        return _reject(
            db, user=user, org_id=org_id, amount=amount, merchant_code=merchant.merchant_code,
            token=token, idempotency_key=idempotency_key, http_status=403,
            code="ALLOCATION_EXPIRED",
            message="Allocation has expired; company funds can no longer be spent." + suffix,
            policy_version_value=version,
        )

    # 9) Approval threshold (amount only — purpose already cleared)
    threshold = Decimal(str(config.get("approval_threshold", "25000")))
    if amount > threshold:
        tx = append_transaction(
            db, org_id, "payment_attempt", amount, f"employee:{user.id}",
            f"merchant:{merchant.merchant_code}", "pending", user.id, token, "PENDING_APPROVAL",
        )
        db.add(
            PaymentException(
                organization_id=org_id,
                transaction_id=tx.id,
                requester_id=user.id,
                justification=f"Amount {amount} exceeds approval threshold {threshold}. Purpose already cleared; awaiting Finance amount approval.",
                status="pending",
            )
        )
        receipt = {
            "ledger_transaction_id": tx.id,
            "policy_version": version,
            "status": "PENDING_APPROVAL",
            "immutable": True,
            "purpose_cleared": True,
        }
        result = GatewayResult(
            http_status=202,
            code="PENDING_APPROVAL",
            message="Amount is above the approval threshold and was sent to Finance.",
            pending=True,
            transaction_id=tx.id,
            policy_version=version,
            receipt=receipt,
        )
        _audit(db, user, "payment.pending_approval", "transaction", str(tx.id), {
            "code": result.code, "policy_version": version, "threshold": str(threshold),
        })
        _store_idempotency(db, organization_id=org_id, user_id=user.id, idempotency_key=idempotency_key, result=result)
        return result

    # 10) Settle
    token.remaining -= amount
    policy.config = {**config, "spent": str(spent + amount)}
    tx = append_transaction(
        db, org_id, "payment", amount, f"token:{token.token_uid}",
        f"merchant:{merchant.merchant_code}", "settled", user.id, token,
    )
    receipt = {
        "ledger_transaction_id": tx.id,
        "policy_version": version,
        "status": "APPROVED",
        "amount": format(amount, ".2f"),
        "merchant": merchant.merchant_code,
        "category_mcc": merchant.mcc,
        "allocation": token.token_uid,
        "description": description,
        "immutable": True,
        "purpose_bound": True,
    }
    result = GatewayResult(
        http_status=200,
        code="APPROVED",
        message="Payment approved and settled within the approved purpose.",
        approved=True,
        transaction_id=tx.id,
        policy_version=version,
        receipt=receipt,
    )
    _audit(db, user, "payment.settled", "transaction", str(tx.id), {
        "code": result.code,
        "policy_version": version,
        "description": description,
        "idempotency_key": idempotency_key,
        "merchant": merchant.merchant_code,
        "mcc": merchant.mcc,
    })
    _store_idempotency(db, organization_id=org_id, user_id=user.id, idempotency_key=idempotency_key, result=result)
    return result
