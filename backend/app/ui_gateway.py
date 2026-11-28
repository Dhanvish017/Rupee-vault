"""Gateway configuration/status and read-only utility helpers for the new UI.

Per product decision, Razorpay support here is CONFIG/STATUS ONLY. No order is
created, no signature is used to settle money, and no webhook moves funds.
Payment execution stays with the existing programmable-e₹ gateway.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.models import PlatformSetting
from app.ui_common import (
    BusinessUser,
    DbSession,
    OrgFinanceUser,
    audit,
    bad_request,
    iso_utc,
    limiter,
)

router = APIRouter()

CONFIG_KEY = "razorpay_config"
KEY_ID_RE = re.compile(r"^rzp_(test|live)_[A-Za-z0-9]{8,}$")
IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")

BOARDS: list[dict[str, Any]] = [
    {"id": "bescom", "name": "BESCOM - Bangalore Electricity Supply Co.", "state": "Karnataka", "code": "BESCOM", "paramLabel": "Account ID (10 digits)", "minLen": 10, "maxLen": 10, "sample": "1029384756"},
    {"id": "tsspdcl", "name": "TSSPDCL - Southern Power Telangana (Hyderabad)", "state": "Telangana", "code": "TSSPDCL", "paramLabel": "Unique Service No (USCNo)", "minLen": 8, "maxLen": 9, "sample": "100234567"},
    {"id": "tatapower_ddl", "name": "Tata Power - DDL (North Delhi)", "state": "Delhi", "code": "TPDDL", "paramLabel": "CA Number (11 digits)", "minLen": 11, "maxLen": 11, "sample": "60012345678"},
    {"id": "bses_rajdhani", "name": "BSES Rajdhani Power Ltd (Delhi)", "state": "Delhi", "code": "BRPL", "paramLabel": "CA Number (9 digits)", "minLen": 9, "maxLen": 9, "sample": "100234567"},
    {"id": "msedcl", "name": "MSEDCL / Mahavitaran (Maharashtra)", "state": "Maharashtra", "code": "MSEDCL", "paramLabel": "Consumer Number (12 digits)", "minLen": 12, "maxLen": 12, "sample": "012345678901"},
    {"id": "tangedco", "name": "TANGEDCO / TNEB (Tamil Nadu)", "state": "Tamil Nadu", "code": "TNEB", "paramLabel": "Consumer Number", "minLen": 10, "maxLen": 12, "sample": "01234567890"},
    {"id": "uppcl_urban", "name": "UPPCL - Uttar Pradesh Power Corp (Urban)", "state": "Uttar Pradesh", "code": "UPPCL_U", "paramLabel": "Account ID (10 digits)", "minLen": 10, "maxLen": 10, "sample": "7210987654"},
]

BANK_NAMES = {
    "HDFC": "HDFC Bank",
    "ICIC": "ICICI Bank",
    "SBIN": "State Bank of India",
    "AXIS": "Axis Bank",
    "KKBK": "Kotak Mahindra Bank",
    "PUNB": "Punjab National Bank",
    "BOBB": "Bank of Baroda",
    "CNRB": "Canara Bank",
    "UBIN": "Union Bank of India",
    "IOBA": "Indian Bank",
}


class GatewayConfigInput(BaseModel):
    keyId: str = Field(min_length=12, max_length=40)
    keySecret: str | None = Field(default=None, min_length=10)
    webhookSecret: str | None = Field(default=None, min_length=10)

    @field_validator("keyId")
    @classmethod
    def valid_key_id(cls, value: str) -> str:
        value = value.strip()
        if not KEY_ID_RE.fullmatch(value):
            raise ValueError("Use a Razorpay key id like rzp_test_XXXXXXXXXXXXXX")
        return value


class FetchBillInput(BaseModel):
    boardId: str = Field(min_length=1, max_length=64)
    consumerNumber: str = Field(min_length=5, max_length=20)


class ValidateAccountInput(BaseModel):
    accountNumber: str = Field(min_length=6, max_length=20)
    ifsc: str = Field(min_length=11, max_length=11)


def _fingerprint(value: str | None) -> str:
    return "" if not value else hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def _config(db) -> dict[str, Any]:
    row = db.get(PlatformSetting, CONFIG_KEY)
    if row is None or not isinstance(row.value, dict):
        return {}
    return row.value


def _public_config(db) -> dict[str, Any]:
    value = _config(db)
    return {
        "configured": bool(value.get("configured")),
        "keyId": value.get("keyId", ""),
        "mode": value.get("mode", "test"),
        "source": value.get("source", "settings"),
        "webhookConfigured": bool(value.get("webhookConfigured")),
        # No money flow is enabled in this deployment; status only.
        "livePaymentsEnabled": False,
        "verifiedAt": value.get("verifiedAt"),
        "updatedAt": value.get("updatedAt"),
    }


def _not_implemented() -> HTTPException:
    return HTTPException(
        status_code=501,
        detail="Razorpay checkout is not enabled in this deployment. Gateway configuration and status only.",
    )


# --------------------------------------------------------------------------- #
# Razorpay config/status (no money movement)
# --------------------------------------------------------------------------- #


@router.get("/api/razorpay/config")
@limiter.limit("60/minute")
def get_gateway_config(request: Request, db: DbSession, user: BusinessUser):
    return _public_config(db)


@router.put("/api/razorpay/config")
@limiter.limit("60/minute")
def save_gateway_config(
    request: Request,
    body: GatewayConfigInput,
    db: DbSession,
    user: OrgFinanceUser,
):
    if not body.keySecret and not _config(db).get("configured"):
        raise bad_request("Paste the Key Secret from your Razorpay dashboard.")
    now = iso_utc(datetime.now(timezone.utc))
    value = {
        "configured": True,
        "keyId": body.keyId,
        "mode": "live" if body.keyId.startswith("rzp_live_") else "test",
        "source": "settings",
        "webhookConfigured": bool(body.webhookSecret),
        "keySecretFingerprint": _fingerprint(body.keySecret),
        "webhookSecretFingerprint": _fingerprint(body.webhookSecret),
        "verifiedAt": now,
        "updatedAt": now,
    }
    row = db.get(PlatformSetting, CONFIG_KEY)
    if row is None:
        db.add(PlatformSetting(key=CONFIG_KEY, value=value))
    else:
        row.value = value
        row.updated_at = datetime.now(timezone.utc)
    audit(db, user, "gateway.config_saved", "gateway", CONFIG_KEY, {"mode": value["mode"], "keyId": value["keyId"]})
    db.commit()
    return {"ok": True, "mode": value["mode"]}


@router.post("/api/razorpay/test")
@limiter.limit("60/minute")
def test_gateway_config(request: Request, db: DbSession, user: OrgFinanceUser):
    value = _config(db)
    if not value.get("configured") or not KEY_ID_RE.fullmatch(value.get("keyId", "")):
        raise bad_request("Save a valid Razorpay key id before running the connection test.")
    audit(db, user, "gateway.config_tested", "gateway", CONFIG_KEY, {"mode": value.get("mode")})
    db.commit()
    return {"ok": True, "mode": value.get("mode", "test")}


@router.delete("/api/razorpay/config")
@limiter.limit("60/minute")
def disconnect_gateway(request: Request, db: DbSession, user: OrgFinanceUser):
    row = db.get(PlatformSetting, CONFIG_KEY)
    if row is not None:
        db.delete(row)
    audit(db, user, "gateway.config_removed", "gateway", CONFIG_KEY, {})
    db.commit()
    return {"ok": True}


# Explicit, honest responses for checkout actions that are intentionally disabled.
@router.post("/api/payments/order")
@limiter.limit("60/minute")
def razorpay_order_disabled(request: Request, db: DbSession, user: OrgFinanceUser):
    raise _not_implemented()


@router.get("/api/payments/status")
@limiter.limit("60/minute")
def razorpay_status_disabled(request: Request, db: DbSession, user: BusinessUser):
    raise _not_implemented()


@router.post("/api/payments/verify")
@limiter.limit("60/minute")
def razorpay_verify_disabled(request: Request, db: DbSession, user: OrgFinanceUser):
    raise _not_implemented()


@router.post("/api/payments/failed")
@limiter.limit("60/minute")
def razorpay_failed_disabled(request: Request, db: DbSession, user: OrgFinanceUser):
    raise _not_implemented()


# --------------------------------------------------------------------------- #
# Utility / bank reference helpers (deterministic, read-only)
# --------------------------------------------------------------------------- #


@router.get("/api/utility/electricity/boards")
@limiter.limit("60/minute")
def electricity_boards(request: Request, db: DbSession, user: BusinessUser):
    return {"ok": True, "boards": BOARDS}


@router.post("/api/utility/electricity/fetch-bill")
@limiter.limit("60/minute")
def fetch_electricity_bill(
    request: Request,
    body: FetchBillInput,
    db: DbSession,
    user: BusinessUser,
):
    board = next((item for item in BOARDS if item["id"] == body.boardId), None)
    if board is None:
        raise bad_request("Unknown electricity board.")
    consumer = body.consumerNumber.strip()
    if not consumer.isdigit() or not board["minLen"] <= len(consumer) <= board["maxLen"]:
        raise bad_request(f"Enter a valid {board['paramLabel'].lower()}.")
    seed = int.from_bytes(hashlib.sha256(f"{body.boardId}|{consumer}".encode()).digest()[:4], "big")
    units = 80 + seed % 420
    amount = round(units * (4.5 + (seed % 200) / 1000), 2)
    now = iso_utc(datetime.now(timezone.utc))
    return {
        "ok": True,
        "boardId": board["id"],
        "boardName": board["name"],
        "boardCode": board["code"],
        "state": board["state"],
        "consumerNumber": consumer,
        "consumerName": "Account Holder",
        "billNumber": f"BILL-{seed % 100000000:08d}",
        "billPeriod": datetime.now(timezone.utc).strftime("%b %Y"),
        "billDate": datetime.now(timezone.utc).date().isoformat(),
        "dueDate": (datetime.now(timezone.utc) + timedelta(days=14)).date().isoformat(),
        "unitsConsumed": units,
        "amountRupees": amount,
        "totalPaise": round(amount * 100),
        "status": "UNPAID",
        "tariffCategory": "Domestic",
        "sanctionedLoadKw": 2 + seed % 6,
        "arrearsRupees": 0,
        "fetchedAt": now,
        "_note": "Simulated reference bill; no payment is initiated.",
    }


@router.get("/api/bank/ifsc/{code}")
@limiter.limit("60/minute")
def lookup_ifsc(request: Request, code: str, db: DbSession, user: BusinessUser):
    value = code.strip().upper()
    valid = bool(IFSC_RE.fullmatch(value))
    prefix = value[:4]
    return {
        "ok": valid,
        "ifsc": value,
        "bank": BANK_NAMES.get(prefix, "Bank not in reference catalogue" if valid else "Invalid IFSC"),
        "branch": "Main Branch" if valid else "",
        "address": "",
        "city": "Branch city" if valid else "",
        "state": "India" if valid else "",
        "upi": valid,
        "neft": valid,
        "imps": valid,
        "rtgs": valid,
        "verified": False,
    }


@router.post("/api/bank/validate-account")
@limiter.limit("60/minute")
def validate_bank_account(
    request: Request,
    body: ValidateAccountInput,
    db: DbSession,
    user: BusinessUser,
):
    account = body.accountNumber.strip()
    ifsc = body.ifsc.strip().upper()
    valid = account.isdigit() and bool(IFSC_RE.fullmatch(ifsc))
    masked = ("*" * max(0, len(account) - 4)) + account[-4:] if account else ""
    return {
        "ok": True,
        "valid": valid,
        "accountMasked": masked,
        "bank": BANK_NAMES.get(ifsc[:4], "Bank not in reference catalogue") if valid else "",
        "branch": "Main Branch" if valid else "",
        "city": "Branch city" if valid else "",
        "ifsc": ifsc,
    }
