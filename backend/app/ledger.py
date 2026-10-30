import base64
import binascii
import hashlib
import json
import os
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.exceptions import InvalidSignature
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import JournalEntry, LedgerTransaction, Organization, Token

GENESIS_HASH = "0" * 64


def _private_key() -> Ed25519PrivateKey:
    path = Path(get_settings().signing_key_path)
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        key = Ed25519PrivateKey.generate()
        key_bytes = key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(fd, "wb") as key_file:
                key_file.write(key_bytes)
            try:
                os.chmod(path, 0o600)
            except OSError:
                pass
            return key
    key = serialization.load_pem_private_key(path.read_bytes(), password=None)
    if not isinstance(key, Ed25519PrivateKey):
        raise ValueError("Configured signing key is not Ed25519")
    return key


def _canonical(payload: dict) -> bytes:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()


def append_transaction(
    db: Session,
    organization_id: int,
    kind: str,
    amount: Decimal,
    from_account: str,
    to_account: str,
    status: str,
    actor_id: int | None,
    token: Token | None = None,
    reason: str | None = None,
) -> LedgerTransaction:
    db.scalar(
        select(Organization)
        .where(Organization.id == organization_id)
        .with_for_update()
    )
    previous = db.scalar(
        select(LedgerTransaction)
        .where(LedgerTransaction.organization_id == organization_id)
        .order_by(LedgerTransaction.id.desc())
        .limit(1)
    )
    created_at = datetime.now(timezone.utc)
    payload = {
        "organization_id": organization_id,
        "token_uid": token.token_uid if token else None,
        "token_owner_id": token.owner_id if token else None,
        "token_policy_id": token.policy_id if token else None,
        "token_status": token.status if token else None,
        "token_initial_amount": format(token.initial_amount, ".2f") if token else None,
        "token_remaining": format(token.remaining, ".2f") if token else None,
        "token_valid_until": token.valid_until.isoformat() if token else None,
        "kind": kind,
        "amount": format(amount, ".2f"),
        "from_account": from_account,
        "to_account": to_account,
        "status": status,
        "reason": reason,
        "actor_id": actor_id,
        "created_at": created_at.isoformat(),
    }
    signature = _private_key().sign(_canonical(payload))
    previous_hash = previous.record_hash if previous else GENESIS_HASH
    digest = hashlib.sha256(previous_hash.encode() + _canonical(payload) + signature).hexdigest()
    tx = LedgerTransaction(
        organization_id=organization_id,
        token_id=token.id if token else None,
        actor_id=actor_id,
        kind=kind,
        amount=amount,
        from_account=from_account,
        to_account=to_account,
        status=status,
        reason=reason,
        payload=payload,
        payload_signature=base64.b64encode(signature).decode(),
        previous_hash=previous_hash,
        record_hash=digest,
        created_at=created_at,
    )
    db.add(tx)
    db.flush()
    if status == "settled":
        db.add_all(
            [
                JournalEntry(
                    transaction_id=tx.id,
                    organization_id=organization_id,
                    account=from_account,
                    debit=amount,
                    credit=Decimal("0"),
                ),
                JournalEntry(
                    transaction_id=tx.id,
                    organization_id=organization_id,
                    account=to_account,
                    debit=Decimal("0"),
                    credit=amount,
                ),
            ]
        )
    return tx


def verify_ledger(db: Session, organization_id: int) -> dict:
    public_key = _private_key().public_key()
    previous_hash = GENESIS_HASH
    checked = 0
    latest_token_states: dict[str, dict] = {}
    for tx in db.scalars(
        select(LedgerTransaction)
        .where(LedgerTransaction.organization_id == organization_id)
        .order_by(LedgerTransaction.id)
    ):
        try:
            signature = base64.b64decode(tx.payload_signature, validate=True)
            public_key.verify(signature, _canonical(tx.payload))
            token = db.get(Token, tx.token_id) if tx.token_id else None
            columns_match = (
                tx.payload.get("organization_id") == tx.organization_id
                and tx.payload.get("token_uid") == (token.token_uid if token else None)
                and tx.payload.get("kind") == tx.kind
                and tx.payload.get("amount") == format(tx.amount, ".2f")
                and tx.payload.get("from_account") == tx.from_account
                and tx.payload.get("to_account") == tx.to_account
                and tx.payload.get("status") == tx.status
                and tx.payload.get("reason") == tx.reason
                and tx.payload.get("actor_id") == tx.actor_id
            )
            signed_time = datetime.fromisoformat(tx.payload["created_at"])
            stored_time = tx.created_at
            if signed_time.tzinfo is None:
                signed_time = signed_time.replace(tzinfo=timezone.utc)
            if stored_time.tzinfo is None:
                stored_time = stored_time.replace(tzinfo=timezone.utc)
            columns_match = columns_match and signed_time == stored_time
            if token is not None:
                token_time = datetime.fromisoformat(tx.payload["token_valid_until"])
                actual_token_time = token.valid_until
                if token_time.tzinfo is None:
                    token_time = token_time.replace(tzinfo=timezone.utc)
                if actual_token_time.tzinfo is None:
                    actual_token_time = actual_token_time.replace(tzinfo=timezone.utc)
                latest_token_states[tx.payload["token_uid"]] = {
                    "transaction_id": tx.id,
                    "token_id": token.id,
                    "owner_id": tx.payload["token_owner_id"],
                    "policy_id": tx.payload["token_policy_id"],
                    "status": tx.payload["token_status"],
                    "initial_amount": tx.payload["token_initial_amount"],
                    "remaining": tx.payload["token_remaining"],
                    "valid_until": token_time,
                    "stored_valid_until": actual_token_time,
                }
            expected = hashlib.sha256(
                previous_hash.encode() + _canonical(tx.payload) + signature
            ).hexdigest()
            entries = db.scalars(
                select(JournalEntry).where(JournalEntry.transaction_id == tx.id)
            ).all()
            if tx.status == "settled":
                journal_matches = (
                    len(entries) == 2
                    and sum((entry.debit for entry in entries), Decimal("0")) == tx.amount
                    and sum((entry.credit for entry in entries), Decimal("0")) == tx.amount
                    and sum((entry.debit for entry in entries), Decimal("0"))
                    == sum((entry.credit for entry in entries), Decimal("0"))
                    and any(entry.account == tx.from_account and entry.debit == tx.amount for entry in entries)
                    and any(entry.account == tx.to_account and entry.credit == tx.amount for entry in entries)
                )
            else:
                journal_matches = not entries
            if (
                not columns_match
                or not journal_matches
                or tx.previous_hash != previous_hash
                or tx.record_hash != expected
            ):
                return {"valid": False, "checked": checked + 1, "first_invalid_id": tx.id}
        except (InvalidSignature, binascii.Error, ValueError, TypeError, KeyError, AttributeError):
            return {"valid": False, "checked": checked + 1, "first_invalid_id": tx.id}
        previous_hash = tx.record_hash
        checked += 1
    for token_state in latest_token_states.values():
        token = db.get(Token, token_state["token_id"])
        if (
            token is None
            or token.owner_id != token_state["owner_id"]
            or token.policy_id != token_state["policy_id"]
            or token.status != token_state["status"]
            or format(token.initial_amount, ".2f") != token_state["initial_amount"]
            or format(token.remaining, ".2f") != token_state["remaining"]
            or token_state["stored_valid_until"] != token_state["valid_until"]
        ):
            return {
                "valid": False,
                "checked": checked,
                "first_invalid_id": token_state["transaction_id"],
            }
    return {"valid": True, "checked": checked, "first_invalid_id": None}
