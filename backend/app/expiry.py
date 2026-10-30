"""Expire allocations and return unspent balances to the company wallet.

Company money sitting on an expired employee/vendor allocation must not stay
spendable. Unspent remaining is ledgered back to the org treasury (company wallet).
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ledger import append_transaction
from app.models import AuditEvent, PlatformSetting, Policy, Token, User

# Ledger account name for the organization company wallet.
COMPANY_WALLET_ACCOUNT = "treasury"
TREASURY_SETTING_KEY = "treasury_balance"


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def allocation_ends_at(token: Token, policy: Policy | None) -> datetime:
    end = as_utc(token.valid_until)
    if policy is None:
        return end
    raw = (policy.config or {}).get("valid_until")
    if not raw:
        return end
    policy_end = datetime.fromisoformat(str(raw))
    return min(end, as_utc(policy_end))


def is_allocation_expired(
    token: Token,
    policy: Policy | None,
    now: datetime | None = None,
) -> bool:
    moment = now or datetime.now(timezone.utc)
    return allocation_ends_at(token, policy) <= as_utc(moment)


def credit_company_wallet(db: Session, amount: Decimal) -> None:
    if amount <= 0:
        return
    setting = db.scalar(
        select(PlatformSetting)
        .where(PlatformSetting.key == TREASURY_SETTING_KEY)
        .with_for_update()
    )
    if setting is None:
        setting = PlatformSetting(
            key=TREASURY_SETTING_KEY,
            value={"value": "0.00"},
        )
        db.add(setting)
        db.flush()
        setting = db.scalar(
            select(PlatformSetting)
            .where(PlatformSetting.key == TREASURY_SETTING_KEY)
            .with_for_update()
        )
        assert setting is not None
    current = Decimal(str(setting.value.get("value", "0")))
    setting.value = {"value": format(current + amount, ".2f")}


def reclaim_expired_token(
    db: Session,
    token: Token,
    policy: Policy | None,
    actor_id: int | None,
    *,
    now: datetime | None = None,
) -> Decimal:
    """Mark an expired active token and move any unspent balance to the company wallet.

    Returns the amount credited to the company wallet (0 if nothing to return).
    Idempotent for already-expired tokens.
    """
    if token.status != "active":
        return Decimal("0.00")
    if not is_allocation_expired(token, policy, now=now):
        return Decimal("0.00")

    amount = Decimal(token.remaining).quantize(Decimal("0.01"))
    token.remaining = Decimal("0.00")
    token.status = "expired"

    if amount > 0:
        tx = append_transaction(
            db,
            token.organization_id,
            "expiry_return",
            amount,
            f"token:{token.token_uid}",
            COMPANY_WALLET_ACCOUNT,
            "settled",
            actor_id,
            token,
            "Unspent allocation returned to company wallet on expiry.",
        )
        credit_company_wallet(db, amount)
        db.add(
            AuditEvent(
                organization_id=token.organization_id,
                actor_id=actor_id,
                action="token.expired",
                object_type="transaction",
                object_id=str(tx.id),
                details={
                    "amount": format(amount, ".2f"),
                    "returned_to": "company_wallet",
                    "token_uid": token.token_uid,
                },
            )
        )
        return amount

    tx = append_transaction(
        db,
        token.organization_id,
        "token_expired",
        Decimal("0.00"),
        f"token:{token.token_uid}",
        COMPANY_WALLET_ACCOUNT,
        "settled",
        actor_id,
        token,
        "Allocation expired with no unspent balance.",
    )
    db.add(
        AuditEvent(
            organization_id=token.organization_id,
            actor_id=actor_id,
            action="token.expired",
            object_type="transaction",
            object_id=str(tx.id),
            details={"amount": "0.00", "returned_to": "company_wallet", "token_uid": token.token_uid},
        )
    )
    return Decimal("0.00")


def process_org_expiries(
    db: Session,
    org_id: int,
    actor_id: int | None,
    *,
    now: datetime | None = None,
) -> dict:
    """Sweep all active org allocations past expiry; unspent → company wallet."""
    moment = now or datetime.now(timezone.utc)
    tokens = db.scalars(
        select(Token)
        .where(Token.organization_id == org_id, Token.status == "active")
        .with_for_update()
    ).all()
    returned = Decimal("0.00")
    processed = 0
    for token in tokens:
        policy = db.scalar(
            select(Policy).where(
                Policy.id == token.policy_id,
                Policy.organization_id == org_id,
            )
        )
        if not is_allocation_expired(token, policy, now=moment):
            continue
        returned += reclaim_expired_token(db, token, policy, actor_id, now=moment)
        processed += 1
    return {
        "processed": processed,
        "returned_to_company_wallet": format(returned, ".2f"),
        # Back-compat for existing API clients / tests
        "returned_to_treasury": format(returned, ".2f"),
    }
