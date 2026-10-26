import csv
import io
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated
from urllib.parse import urlsplit, urlunsplit

from fastapi import Depends, FastAPI, Form, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.dependencies import current_user, require_org, require_roles
from app.ledger import append_transaction, verify_ledger
from app.models import (
    AuditEvent,
    Invoice,
    JournalEntry,
    LedgerTransaction,
    Merchant,
    Organization,
    PaymentException,
    PlatformSetting,
    Policy,
    Token,
    User,
)
from app.policy import evaluate_payment
from app.schemas import (
    AllocationInput,
    EmployeeInput,
    ExceptionDecision,
    ExceptionInput,
    InvoiceInput,
    MerchantInput,
    OrganizationAdminInput,
    OrganizationInput,
    OrganizationSettingsInput,
    PasswordChangeInput,
    PaymentInput,
    PlatformSettingsInput,
    PolicyInput,
    PolicyStatusInput,
    AccountAccessInput,
    LoginOutput,
    MfaInput,
    TokenOutput,
    TokenTransferInput,
    UserOutput,
)
from app.security import create_access_token, create_mfa_token, read_token_claims, verify_password

settings = get_settings()
limiter = Limiter(key_func=get_remote_address, default_limits=[settings.rate_limit])
app = FastAPI(
    title="Project E-Rupee API",
    description="Local simulated programmable e₹ middleware. Not an RBI/CBDC integration.",
    version="0.1.0",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
frontend_origins = [settings.frontend_origin]
frontend_origin_parts = urlsplit(settings.frontend_origin)
if frontend_origin_parts.hostname in ("localhost", "127.0.0.1"):
    alternate_hostname = "127.0.0.1" if frontend_origin_parts.hostname == "localhost" else "localhost"
    alternate_netloc = f"{alternate_hostname}:{frontend_origin_parts.port}" if frontend_origin_parts.port else alternate_hostname
    frontend_origins.append(urlunsplit(frontend_origin_parts._replace(netloc=alternate_netloc)))

app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)


def organization_id(user: User) -> int:
    return require_org(user)


def iso_utc(value: datetime | None) -> str | None:
    """Serialize as an explicit UTC ISO-8601 string.

    SQLite returns naive datetimes (the values are UTC); without a timezone
    marker browsers would interpret them as local time and display them shifted.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def is_escrow_token(db: Session, token: Token) -> bool:
    """Escrow is defined by the policy's milestone flag, not by its display name."""
    policy = db.get(Policy, token.policy_id)
    return bool(policy and policy.config.get("milestone_required", False))


_PROCESS_STARTED = time.monotonic()
_failed_login_marks: list[datetime] = []
_PAYMENT_KINDS = {"payment", "escrow_release", "payment_exception_settlement"}


def record_failed_login() -> None:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=2)
    _failed_login_marks[:] = [mark for mark in _failed_login_marks if mark >= cutoff]
    _failed_login_marks.append(now)


def failed_logins_today() -> int:
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    return sum(1 for mark in _failed_login_marks if mark >= start)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def platform_snapshot(db: Session, orgs: list[Organization], transactions: list[LedgerTransaction], verification_results: list[dict]) -> dict:
    today = datetime.now(timezone.utc).date()
    month_start = today.replace(day=1)
    week = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    week_counts = {day: 0 for day in week}
    payments_this_month = 0
    for tx in transactions:
        if tx.status != "settled" or tx.kind not in _PAYMENT_KINDS or tx.created_at is None:
            continue
        day = _as_utc(tx.created_at).date()
        if day >= month_start and day.month == today.month and day.year == today.year:
            payments_this_month += 1
        if day in week_counts:
            week_counts[day] += 1
    user_counts = {
        org_id: count
        for org_id, count in db.execute(
            select(User.organization_id, func.count())
            .where(User.organization_id.is_not(None))
            .group_by(User.organization_id)
        ).all()
    }
    debit_total, credit_total = db.execute(
        select(
            func.coalesce(func.sum(JournalEntry.debit), 0),
            func.coalesce(func.sum(JournalEntry.credit), 0),
        )
    ).one()
    ledger_balanced = Decimal(str(debit_total)) == Decimal(str(credit_total))
    audit_chain_intact = all(result.get("valid") for result in verification_results)
    return {
        "organization_count": len(orgs),
        "payments_this_month": payments_this_month,
        "subscription_billed": False,
        "services_up": ledger_balanced and audit_chain_intact,
        "organizations": [
            {
                "id": org.id,
                "name": org.name,
                "plan": org.plan,
                "users": int(user_counts.get(org.id, 0)),
                "status": org.status,
            }
            for org in sorted(orgs, key=lambda org: org.name.lower())
        ],
        "uptime_minutes": int((time.monotonic() - _PROCESS_STARTED) // 60),
        "ledger_balanced": ledger_balanced,
        "audit_chain_intact": audit_chain_intact,
        "failed_logins_today": failed_logins_today(),
        "payments_this_week": [
            {"date": day.isoformat(), "label": day.strftime("%a"), "count": week_counts[day]}
            for day in week
        ],
    }


def audit(db: Session, user: User, action: str, obj_type: str, obj_id: str, details: dict) -> None:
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


@app.get("/api/health")
def health():
    return {"status": "ok", "mode": "local-simulation"}


@app.get("/api/auth/captcha")
@limiter.limit("30/minute")
def auth_captcha(request: Request, response: Response):
    from app.captcha import issue

    response.headers["Cache-Control"] = "no-store"
    challenge_id, answer, image_png = issue()
    # #region agent log
    try:
        import json
        import time
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "runId": "post-fix", "hypothesisId": "I", "location": "main.py:captcha", "message": "issued sum check", "data": {"answer_len": len(answer), "image_len": len(image_png)}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    return {"captcha_id": challenge_id, "image_png": image_png}


@app.post("/api/auth/login", response_model=LoginOutput)
@limiter.limit("10/minute")
def login(
    request: Request,
    response: Response,
    form: Annotated[OAuth2PasswordRequestForm, Depends()],
    captcha_id: Annotated[str, Form()] = "",
    captcha_answer: Annotated[str, Form()] = "",
    db: Session = Depends(get_db),
):
    from app.captcha import verify as verify_captcha

    response.headers["Cache-Control"] = "no-store"
    user = db.scalar(select(User).where(func.lower(User.email) == form.username.lower()))
    password_ok = user is not None and verify_password(form.password, user.password_hash)
    # #region agent log
    try:
        import json
        import time
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "hypothesisId": "C", "location": "main.py:login", "message": "login attempt", "data": {"known_user": user is not None, "active": bool(user and user.is_active), "password_len": len(form.password), "password_ok": password_ok}, "timestamp": int(time.time() * 1000)}) + "\n")
            _log.write(json.dumps({"sessionId": "f66c1b", "runId": "post-fix", "hypothesisId": "P", "location": "main.py:login", "message": "password compare", "data": {"matches_expected": form.password == "LocalDemoPass123!", "hash_len": len(user.password_hash) if user and user.password_hash else 0, "hash_prefix": (user.password_hash[:12] if user and user.password_hash else ""), "db": get_settings().database_url}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    captcha_ok = verify_captcha(captcha_id, captcha_answer)
    if not captcha_ok:
        stage = "captcha_failed"
    elif user is None or not user.is_active or not password_ok:
        stage = "password_failed"
    elif user.pin_hash:
        stage = "mfa_verify"
    else:
        stage = "mfa_setup"
    # #region agent log
    try:
        import json
        import time
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "runId": "post-fix", "hypothesisId": "E", "location": "main.py:login", "message": "login stage", "data": {"captcha_ok": captcha_ok, "password_ok": password_ok, "stage": stage, "totp_enabled": bool(user and user.totp_enabled), "pin_set": bool(user and user.pin_hash)}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    if not captcha_ok:
        record_failed_login()
        raise HTTPException(status_code=400, detail="The check code doesn't match. Enter the new one shown in the image.")
    if user is None or not user.is_active or not password_ok:
        record_failed_login()
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    if not user.pin_hash:
        return LoginOutput(mfa_setup_required=True, mfa_token=create_mfa_token(user, "mfa_setup"))
    return LoginOutput(mfa_required=True, mfa_token=create_mfa_token(user, "mfa_verify"))


@app.post("/api/auth/mfa", response_model=TokenOutput)
@limiter.limit("8/minute")
def confirm_mfa(data: MfaInput, request: Request, response: Response, db: Session = Depends(get_db)):
    from app.security import hash_password

    response.headers["Cache-Control"] = "no-store"
    claims = read_token_claims(data.mfa_token)
    purpose = claims.get("purpose")
    if purpose not in {"mfa_setup", "mfa_verify"}:
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.")
    try:
        user_id = int(claims.get("sub", ""))
    except (TypeError, ValueError):
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.") from None
    user = db.get(User, user_id)
    weak_pin = len(set(data.code)) == 1 or data.code == "654321"
    pin_matches = bool(
        user and user.is_active and user.pin_hash and verify_password(data.code, user.pin_hash)
    )
    code_ok = bool(user and user.is_active and ((purpose == "mfa_setup" and not weak_pin) or (purpose == "mfa_verify" and pin_matches)))
    # #region agent log
    try:
        import json
        import time
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "runId": "post-fix", "hypothesisId": "F", "location": "main.py:mfa", "message": "second step", "data": {"purpose": purpose, "active": bool(user and user.is_active), "code_len": len(data.code), "code_ok": code_ok, "weak_pin": weak_pin}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.")
    if purpose == "mfa_setup":
        if weak_pin:
            raise HTTPException(status_code=422, detail="Choose a sign-in code that is not all one digit or 654321.")
        user.pin_hash = hash_password(data.code)
        audit(db, user, "account.mfa_enabled", "user", str(user.id), {})
        db.commit()
        return {"access_token": create_access_token(user)}
    if not pin_matches:
        record_failed_login()
        raise HTTPException(status_code=401, detail="That sign-in code is incorrect.")
    return {"access_token": create_access_token(user)}


@app.get("/api/auth/me", response_model=UserOutput)
def me(user: Annotated[User, Depends(current_user)], db: Session = Depends(get_db)):
    org = db.get(Organization, user.organization_id) if user.organization_id is not None else None
    return UserOutput(
        id=user.id, email=user.email, full_name=user.full_name, role=user.role,
        organization_id=user.organization_id, organization_name=org.name if org else None,
    )


@app.post("/api/auth/change-password")
def change_password(
    data: PasswordChangeInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    same_password = data.new_password == data.current_password
    current_matches = verify_password(data.current_password, user.password_hash)
    # #region agent log
    try:
        import json
        import time
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "hypothesisId": "B", "location": "main.py:change_password", "message": "password check", "data": {"user_id": user.id, "role": user.role, "current_len": len(data.current_password), "new_len": len(data.new_password), "same_password": same_password, "current_matches": current_matches}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    if same_password:
        raise HTTPException(status_code=422, detail="Choose a password that is different from the current one.")
    if not current_matches:
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    from app.security import hash_password

    user.password_hash = hash_password(data.new_password)
    user.provisioned_password = None
    audit(db, user, "account.password_changed", "user", str(user.id), {})
    db.commit()
    return {"changed": True}


@app.get("/api/organizations")
def list_organizations(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    return db.scalars(select(Organization).order_by(Organization.name)).all()


@app.post("/api/organizations")
def create_organization(
    data: OrganizationInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    if db.scalar(select(Organization).where(Organization.name == data.name)):
        raise HTTPException(status_code=409, detail="An organization with that name already exists.")
    org = Organization(name=data.name)
    db.add(org)
    db.flush()
    audit(db, user, "organization.created", "organization", str(org.id), {"name": org.name})
    db.commit()
    return {"id": org.id, "name": org.name, "status": org.status}


@app.post("/api/organizations/{org_id}/admin")
def create_organization_admin(
    org_id: int,
    data: OrganizationAdminInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    org = db.get(Organization, org_id)
    if org is None:
        raise HTTPException(status_code=404, detail="Organization was not found.")
    email = data.email.strip().lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="That email is already registered.")
    from app.security import hash_password

    admin = User(
        email=email,
        full_name=data.full_name.strip(),
        password_hash=hash_password(data.password),
        provisioned_password=data.password,
        role="org_admin",
        organization_id=org_id,
    )
    db.add(admin)
    db.flush()
    audit(db, user, "organization.admin_created", "user", str(admin.id), {"organization_id": org_id})
    db.commit()
    return {"id": admin.id, "email": admin.email, "full_name": admin.full_name, "role": admin.role}


@app.get("/api/organization-admins")
def list_organization_admins(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    admins = db.scalars(select(User).where(User.role == "org_admin").order_by(User.full_name)).all()
    org_ids = {admin.organization_id for admin in admins if admin.organization_id is not None}
    org_names = {
        org.id: org.name
        for org in db.scalars(select(Organization).where(Organization.id.in_(org_ids))).all()
    } if org_ids else {}
    demo_password = settings.demo_password or ""
    rows = []
    for admin in admins:
        password = admin.provisioned_password
        if password is None and demo_password and verify_password(demo_password, admin.password_hash):
            password = demo_password
        rows.append({
            "id": admin.id,
            "full_name": admin.full_name,
            "email": admin.email,
            "organization_name": org_names.get(admin.organization_id, ""),
            "password": password,
        })
    return rows


@app.get("/api/dashboard")
def dashboard(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    if user.role == "super_admin":
        orgs = db.scalars(select(Organization)).all()
        results = [verify_ledger(db, org.id) for org in orgs]
        all_txs = db.scalars(select(LedgerTransaction)).all()
        all_tokens = db.scalars(select(Token)).all()
        settled = [tx for tx in all_txs if tx.status == "settled"]
        return {
            "total_issued": str(sum((tx.amount for tx in settled if tx.kind == "issuance"), Decimal("0"))),
            "total_spent": str(sum((tx.amount for tx in settled if tx.kind in ("payment", "escrow_release")), Decimal("0")) - sum((tx.amount for tx in settled if tx.kind == "refund"), Decimal("0"))),
            "available_balance": str(sum((token.remaining for token in all_tokens), Decimal("0"))),
            "rejected_attempts": sum(1 for tx in all_txs if tx.status == "rejected"),
            "expired_funds": str(sum((tx.amount for tx in settled if tx.kind == "expiry_return"), Decimal("0"))),
            "escrow_balance": str(sum((t.remaining for t in all_tokens if is_escrow_token(db, t)), Decimal("0"))),
            "verification": {"valid": all(x["valid"] for x in results), "organizations_checked": len(results), "results": results},
            "recent_transactions": [transaction_dict(tx) for tx in sorted(all_txs, key=lambda x: x.id, reverse=True)[:10]],
            "platform": platform_snapshot(db, orgs, all_txs, results),
        }
    org_id = organization_id(user)
    token_query = select(Token).where(Token.organization_id == org_id)
    if user.role in ("employee", "vendor"):
        token_query = token_query.where(Token.owner_id == user.id)
    tokens = db.scalars(token_query).all()
    tx_query = select(LedgerTransaction).where(LedgerTransaction.organization_id == org_id)
    if user.role in ("employee", "vendor"):
        token_ids = [token.id for token in tokens]
        tx_query = tx_query.where(
            (LedgerTransaction.token_id.in_(token_ids)) | (LedgerTransaction.actor_id == user.id)
        )
    txs = db.scalars(tx_query.order_by(LedgerTransaction.id.desc())).all()
    successful = [tx for tx in txs if tx.status == "settled"]
    total_issued = sum((tx.amount for tx in successful if tx.kind == "issuance"), Decimal("0"))
    total_spent = sum(
        (tx.amount for tx in successful if tx.kind in ("payment", "escrow_release")),
        Decimal("0"),
    ) - sum((tx.amount for tx in successful if tx.kind == "refund"), Decimal("0"))
    expired = sum(
        (tx.amount for tx in successful if tx.kind == "expiry_return"), Decimal("0")
    )
    verification = verify_ledger(db, org_id)
    return {
        "total_issued": str(total_issued),
        "total_spent": str(total_spent),
        "available_balance": str(sum((t.remaining for t in tokens), Decimal("0"))),
        "rejected_attempts": sum(1 for tx in txs if tx.status == "rejected"),
        "expired_funds": str(expired),
        "escrow_balance": str(sum((t.remaining for t in tokens if is_escrow_token(db, t)), Decimal("0"))),
        "verification": verification,
        "recent_transactions": [transaction_dict(tx) for tx in txs[:10]],
    }


def transaction_dict(tx: LedgerTransaction) -> dict:
    return {
        "id": tx.id,
        "kind": tx.kind,
        "amount": str(tx.amount),
        "from_account": tx.from_account,
        "to_account": tx.to_account,
        "status": tx.status,
        "reason": tx.reason,
        "created_at": iso_utc(tx.created_at),
        "record_hash": tx.record_hash,
    }


@app.get("/api/transactions")
def transactions(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    search: str = Query(default="", max_length=120),
    status: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=100),
):
    query = select(LedgerTransaction)
    if user.role != "super_admin":
        query = query.where(LedgerTransaction.organization_id == organization_id(user))
    if user.role in ("employee", "vendor"):
        owned_ids = select(Token.id).where(
            Token.organization_id == user.organization_id, Token.owner_id == user.id
        )
        query = query.where(
            (LedgerTransaction.token_id.in_(owned_ids)) | (LedgerTransaction.actor_id == user.id)
        )
    if status:
        query = query.where(LedgerTransaction.status == status)
    if start_date:
        query = query.where(LedgerTransaction.created_at >= start_date)
    if end_date:
        query = query.where(LedgerTransaction.created_at <= end_date)
    if search:
        pattern = f"%{search}%"
        query = query.where(
            LedgerTransaction.kind.ilike(pattern)
            | LedgerTransaction.from_account.ilike(pattern)
            | LedgerTransaction.to_account.ilike(pattern)
            | LedgerTransaction.reason.ilike(pattern)
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    items = db.scalars(query.order_by(LedgerTransaction.id.desc()).offset(offset).limit(limit)).all()
    return {"items": [transaction_dict(tx) for tx in items], "total": total, "offset": offset, "limit": limit}


@app.post("/api/payments")
def create_payment(
    data: PaymentInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("employee")),
):
    org_id = organization_id(user)
    token = db.scalar(
        select(Token)
        .where(Token.token_uid == data.token_uid, Token.organization_id == org_id)
        .with_for_update()
    )
    if token is None or token.owner_id != user.id:
        reason = "Allocated token was not found for this employee."
        tx = append_transaction(
            db, org_id, "payment_attempt", data.amount, f"employee:{user.id}",
            f"merchant:{data.merchant_code}", "rejected", user.id, reason=reason
        )
        audit(db, user, "payment.rejected", "transaction", str(tx.id), {"reason": reason})
        db.commit()
        return {"transaction": transaction_dict(tx), "approved": False}
    policy = db.scalar(
        select(Policy).where(
            Policy.id == token.policy_id, Policy.organization_id == org_id
        ).with_for_update()
    )
    merchant = db.scalar(
        select(Merchant).where(
            Merchant.organization_id == org_id, Merchant.merchant_code == data.merchant_code
        )
    )
    if policy is None:
        reason = "Token policy is unavailable."
        tx = append_transaction(
            db, org_id, "payment_attempt", data.amount, f"employee:{user.id}",
            f"merchant:{data.merchant_code}", "rejected", user.id, token, reason
        )
        audit(db, user, "payment.rejected", "transaction", str(tx.id), {"reason": reason})
        db.commit()
        return {"transaction": transaction_dict(tx), "approved": False}
    if policy.status != "active":
        rejection = "This spending policy is no longer active."
    elif merchant is None:
        rejection = "Merchant is not registered for this organization."
    elif not merchant.verified:
        rejection = "Merchant has not been verified by Finance."
    else:
        rejection = None
    if rejection is None:
        request_data = {
            "beneficiary_id": user.id,
            "merchant_id": merchant.merchant_code,
            "mcc": merchant.mcc,
            "amount": data.amount,
            "milestone_approved": False,
        }
        policy_data = {
            **policy.config,
            "budget_remaining": str(Decimal(policy.config["budget"]) - Decimal(policy.config.get("spent", "0"))),
            "valid_from": datetime.fromisoformat(policy.config["valid_from"]),
            "valid_until": datetime.fromisoformat(policy.config["valid_until"]),
        }
        rejection = evaluate_payment(
            policy_data,
            request_data,
            {
                "owner_id": token.owner_id,
                "status": token.status,
                "remaining": token.remaining,
                "valid_until": token.valid_until,
            },
        )
    if rejection:
        tx = append_transaction(
            db, org_id, "payment_attempt", data.amount, f"employee:{user.id}",
            f"merchant:{data.merchant_code}", "rejected", user.id, token, rejection
        )
        audit(db, user, "payment.rejected", "transaction", str(tx.id), {"reason": rejection})
        db.commit()
        return {"transaction": transaction_dict(tx), "approved": False}
    token.remaining -= data.amount
    policy.config = {
        **policy.config,
        "spent": str(Decimal(policy.config.get("spent", "0")) + data.amount),
    }
    tx = append_transaction(
        db, org_id, "payment", data.amount, f"token:{token.token_uid}",
        f"merchant:{merchant.merchant_code}", "settled", user.id, token
    )
    audit(db, user, "payment.settled", "transaction", str(tx.id), {"description": data.description})
    db.commit()
    return {"transaction": transaction_dict(tx), "approved": True}


@app.post("/api/invoices")
def submit_invoice(
    data: InvoiceInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("vendor")),
):
    org_id = organization_id(user)
    token = db.scalar(
        select(Token).where(
            Token.token_uid == data.token_uid, Token.organization_id == org_id
        ).with_for_update()
    )
    now = datetime.now(timezone.utc)
    token_expiry = token.valid_until if token else now
    if token_expiry.tzinfo is None:
        token_expiry = token_expiry.replace(tzinfo=timezone.utc)
    if token is None or token.status != "active" or token.owner_id != user.id or token_expiry <= now:
        raise HTTPException(status_code=404, detail="Active vendor escrow token was not found.")
    token_policy = db.get(Policy, token.policy_id)
    if token_policy is None or not token_policy.config.get("milestone_required", False):
        raise HTTPException(status_code=422, detail="Invoices can only be submitted against a milestone escrow.")
    reserved = db.scalar(
        select(func.coalesce(func.sum(Invoice.amount), 0)).where(
            Invoice.token_id == token.id, Invoice.status.in_(("submitted", "approved"))
        )
    ) or Decimal("0")
    if data.amount + Decimal(str(reserved)) > token.remaining:
        raise HTTPException(status_code=422, detail="Invoice amount exceeds the available escrow.")
    invoice = Invoice(
        organization_id=org_id, vendor_id=user.id, token_id=token.id,
        invoice_number=data.invoice_number, amount=data.amount, milestone=data.milestone,
        evidence=data.evidence,
    )
    db.add(invoice)
    db.flush()
    audit(db, user, "invoice.submitted", "invoice", str(invoice.id), {"amount": str(data.amount)})
    db.commit()
    return invoice_dict(invoice)


def invoice_dict(invoice: Invoice) -> dict:
    return {
        "id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "amount": str(invoice.amount),
        "milestone": invoice.milestone,
        "evidence": invoice.evidence,
        "milestone_approved": invoice.milestone_approved,
        "status": invoice.status,
        "created_at": iso_utc(invoice.created_at),
    }


@app.get("/api/invoices")
def list_invoices(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    if user.role not in ("vendor", "finance", "org_admin"):
        raise HTTPException(status_code=403, detail="Your role cannot view invoice evidence.")
    org_id = organization_id(user)
    query = select(Invoice).where(Invoice.organization_id == org_id)
    if user.role == "vendor":
        query = query.where(Invoice.vendor_id == user.id)
    return [invoice_dict(x) for x in db.scalars(query.order_by(Invoice.id.desc())).all()]


@app.post("/api/invoices/{invoice_id}/milestone-approval")
def approve_milestone(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    invoice = db.scalar(
        select(Invoice).where(
            Invoice.id == invoice_id, Invoice.organization_id == organization_id(user)
        ).with_for_update()
    )
    if invoice is None or invoice.status != "submitted":
        raise HTTPException(status_code=404, detail="Pending invoice was not found.")
    invoice.milestone_approved = True
    invoice.status = "approved"
    audit(db, user, "invoice.milestone_approved", "invoice", str(invoice.id), {})
    db.commit()
    return invoice_dict(invoice)


@app.post("/api/invoices/{invoice_id}/release")
def release_escrow(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    invoice = db.scalar(
        select(Invoice).where(
            Invoice.id == invoice_id, Invoice.organization_id == organization_id(user)
        ).with_for_update()
    )
    if invoice is None or invoice.status != "approved" or not invoice.milestone_approved:
        raise HTTPException(status_code=409, detail="Invoice milestone must be approved before release.")
    token = db.scalar(
        select(Token).where(
            Token.id == invoice.token_id, Token.organization_id == invoice.organization_id
        ).with_for_update()
    )
    if token is None or token.status != "active" or token.remaining < invoice.amount:
        raise HTTPException(status_code=409, detail="Escrow balance is insufficient for this release.")
    token_expiry = token.valid_until
    if token_expiry.tzinfo is None:
        token_expiry = token_expiry.replace(tzinfo=timezone.utc)
    if token_expiry <= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="Escrow token has expired.")
    token.remaining -= invoice.amount
    invoice.status = "released"
    tx = append_transaction(
        db, invoice.organization_id, "escrow_release", invoice.amount,
        f"escrow:{token.token_uid}", f"vendor:{invoice.vendor_id}", "settled", user.id, token
    )
    audit(db, user, "escrow.released", "transaction", str(tx.id), {"invoice_id": invoice.id})
    db.commit()
    return {"invoice": invoice_dict(invoice), "transaction": transaction_dict(tx)}


@app.post("/api/invoices/{invoice_id}/refund")
def refund_invoice(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    invoice = db.scalar(
        select(Invoice).where(
            Invoice.id == invoice_id, Invoice.organization_id == organization_id(user)
        ).with_for_update()
    )
    if invoice is None or invoice.status != "released":
        raise HTTPException(status_code=409, detail="Only a released invoice can be refunded.")
    token = db.scalar(
        select(Token).where(
            Token.id == invoice.token_id, Token.organization_id == invoice.organization_id
        ).with_for_update()
    )
    if token is None:
        raise HTTPException(status_code=409, detail="Escrow token is unavailable.")
    token.remaining += invoice.amount
    invoice.status = "refunded"
    token_expiry = token.valid_until
    if token_expiry.tzinfo is None:
        token_expiry = token_expiry.replace(tzinfo=timezone.utc)
    refund_account = f"escrow:{token.token_uid}"
    if token.status != "active" or token_expiry <= datetime.now(timezone.utc):
        token.remaining -= invoice.amount
        refund_account = "treasury"
        treasury = db.scalar(
            select(PlatformSetting)
            .where(PlatformSetting.key == "treasury_balance")
            .with_for_update()
        )
        if treasury is None:
            raise HTTPException(status_code=409, detail="Simulated treasury is not configured.")
        treasury.value = {
            "value": str(Decimal(str(treasury.value["value"])) + invoice.amount)
        }
    tx = append_transaction(
        db, invoice.organization_id, "refund", invoice.amount,
        f"vendor:{invoice.vendor_id}", refund_account, "settled", user.id, token
    )
    audit(db, user, "escrow.refunded", "transaction", str(tx.id), {"invoice_id": invoice.id})
    db.commit()
    return {"invoice": invoice_dict(invoice), "transaction": transaction_dict(tx)}


@app.post("/api/expiry/process")
def process_expiry(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin")),
):
    org_id = organization_id(user)
    now = datetime.now(timezone.utc)
    active_tokens = db.scalars(
        select(Token)
        .where(
            Token.organization_id == org_id,
            Token.status == "active",
        )
        .with_for_update()
    ).all()
    treasury = db.scalar(
        select(PlatformSetting)
        .where(PlatformSetting.key == "treasury_balance")
        .with_for_update()
    )
    if treasury is None:
        raise HTTPException(status_code=409, detail="Simulated treasury is not configured.")
    returned = Decimal("0")
    expired_count = 0
    for token in active_tokens:
        token_expiry = token.valid_until
        if token_expiry.tzinfo is None:
            token_expiry = token_expiry.replace(tzinfo=timezone.utc)
        policy = db.scalar(
            select(Policy).where(
                Policy.id == token.policy_id, Policy.organization_id == org_id
            )
        )
        if policy is None:
            raise HTTPException(status_code=409, detail="Token policy is unavailable.")
        policy_expiry = datetime.fromisoformat(policy.config["valid_until"])
        if policy_expiry.tzinfo is None:
            policy_expiry = policy_expiry.replace(tzinfo=timezone.utc)
        if min(token_expiry, policy_expiry) > now:
            continue
        amount = token.remaining
        token.remaining = Decimal("0")
        token.status = "expired"
        expired_count += 1
        if amount > 0:
            tx = append_transaction(
                db, org_id, "expiry_return", amount, f"token:{token.token_uid}",
                "treasury", "settled", user.id, token
            )
            audit(db, user, "token.expired", "transaction", str(tx.id), {"amount": str(amount)})
            returned += amount
        else:
            tx = append_transaction(
                db, org_id, "token_expired", Decimal("0"), f"token:{token.token_uid}",
                "treasury", "settled", user.id, token
            )
            audit(db, user, "token.expired", "transaction", str(tx.id), {"amount": "0.00"})
    if returned:
        treasury.value = {
            "value": str(Decimal(str(treasury.value["value"])) + returned)
        }
    db.commit()
    return {"processed": expired_count, "returned_to_treasury": str(returned)}


@app.get("/api/ledger/verify")
def ledger_verification(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    return verify_ledger(db, organization_id(user))


@app.get("/api/reconciliation.csv")
def reconciliation_csv(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin")),
):
    org_id = organization_id(user)
    rows = db.scalars(
        select(LedgerTransaction).where(LedgerTransaction.organization_id == org_id)
        .order_by(LedgerTransaction.id)
    ).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "created_at", "kind", "amount_inr", "status", "from", "to", "reason", "hash"])
    def spreadsheet_safe(value: str | None) -> str:
        text = value or ""
        return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text

    for tx in rows:
        writer.writerow([tx.id, iso_utc(tx.created_at), tx.kind, tx.amount, tx.status,
                         spreadsheet_safe(tx.from_account), spreadsheet_safe(tx.to_account),
                         spreadsheet_safe(tx.reason), tx.record_hash])
    return Response(output.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=erupeer-reconciliation.csv"})


@app.get("/api/reconciliation.pdf")
def reconciliation_pdf(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin", "super_admin")),
):
    org_id = organization_id(user)
    rows = db.scalars(
        select(LedgerTransaction).where(LedgerTransaction.organization_id == org_id)
        .order_by(LedgerTransaction.id)
    ).all()
    output = io.BytesIO()
    pdf = canvas.Canvas(output, pagesize=letter)
    pdf.setTitle("Project E-Rupee simulated reconciliation")
    pdf.drawString(50, 755, "Project E-Rupee — Local simulation reconciliation")
    pdf.drawString(50, 738, "Not an RBI/CBDC statement")
    y = 710
    for tx in rows:
        line = f"#{tx.id} {tx.created_at:%Y-%m-%d %H:%M} | {tx.kind} | INR {tx.amount} | {tx.status}"
        pdf.drawString(50, y, line[:110])
        y -= 16
        if y < 50:
            pdf.showPage()
            y = 750
    pdf.save()
    return Response(output.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": "attachment; filename=erupeer-reconciliation.pdf"})


@app.post("/api/merchants")
def create_merchant(
    data: MerchantInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    org_id = organization_id(user)
    merchant = Merchant(
        organization_id=org_id, merchant_code=data.merchant_code,
        name=data.name, mcc=data.mcc, verified=False,
    )
    db.add(merchant)
    db.flush()
    audit(db, user, "merchant.created", "merchant", str(merchant.id), {})
    db.commit()
    return {"id": merchant.id, "merchant_code": merchant.merchant_code, "name": merchant.name,
            "mcc": merchant.mcc, "verified": merchant.verified}


@app.get("/api/merchants")
def list_merchants(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    return db.scalars(
        select(Merchant).where(Merchant.organization_id == organization_id(user))
        .order_by(Merchant.name)
    ).all()


@app.post("/api/policies")
def create_policy(
    data: PolicyInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = organization_id(user)
    beneficiary = db.get(User, data.beneficiary_id)
    if beneficiary is None or beneficiary.organization_id != org_id or beneficiary.role not in ("employee", "vendor"):
        raise HTTPException(status_code=404, detail="Policy beneficiary is not in this organization.")
    if not data.milestone_required and (not data.merchant_ids or not data.allowed_mcc):
        raise HTTPException(status_code=422, detail="Expense policies require merchant and MCC allowlists.")
    if data.milestone_required != (beneficiary.role == "vendor"):
        raise HTTPException(status_code=422, detail="Employee expense policies and vendor milestone policies require matching beneficiary roles.")
    approved_merchants = db.scalars(
        select(Merchant).where(
            Merchant.organization_id == org_id,
            Merchant.merchant_code.in_(data.merchant_ids),
            Merchant.verified.is_(True),
        )
    ).all() if data.merchant_ids else []
    if len(approved_merchants) != len(set(data.merchant_ids)) or any(
        merchant.mcc not in data.allowed_mcc for merchant in approved_merchants
    ):
        raise HTTPException(status_code=422, detail="Policy merchant allowlists must reference verified merchants and matching MCCs.")
    if (
        data.valid_from.tzinfo is None
        or data.valid_until.tzinfo is None
        or data.valid_until <= data.valid_from
        or data.max_transaction > data.budget
    ):
        raise HTTPException(status_code=422, detail="Policy dates or transaction limit are inconsistent.")
    status = "active" if user.role == "finance" else "pending"
    config = {
        "beneficiary_id": data.beneficiary_id,
        "merchant_ids": data.merchant_ids,
        "allowed_mcc": data.allowed_mcc,
        "budget": str(data.budget),
        "budget_remaining": str(data.budget),
        "max_transaction": str(data.max_transaction),
        "valid_from": data.valid_from.isoformat(),
        "valid_until": data.valid_until.isoformat(),
        "milestone_required": data.milestone_required,
    }
    policy = Policy(organization_id=org_id, name=data.name, config=config, status=status)
    db.add(policy)
    db.flush()
    audit(db, user, "policy.created", "policy", str(policy.id), {"name": policy.name})
    db.commit()
    return {"id": policy.id, "name": policy.name, "config": policy.config}


@app.post("/api/policies/{policy_id}/approval")
def approve_policy(
    policy_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    policy = db.scalar(
        select(Policy).where(
            Policy.id == policy_id, Policy.organization_id == organization_id(user)
        ).with_for_update()
    )
    if policy is None or policy.status != "pending":
        raise HTTPException(status_code=404, detail="Pending policy was not found.")
    policy.status = "active"
    audit(db, user, "policy.approved", "policy", str(policy.id), {})
    db.commit()
    return {"id": policy.id, "name": policy.name, "status": policy.status}


@app.post("/api/policies/{policy_id}/status")
def set_policy_status(
    policy_id: int,
    data: PolicyStatusInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    policy = db.scalar(
        select(Policy).where(
            Policy.id == policy_id, Policy.organization_id == organization_id(user)
        ).with_for_update()
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Policy was not found.")
    if policy.status == "pending":
        raise HTTPException(status_code=409, detail="Approve the pending policy before changing its status.")
    if policy.status == data.status:
        raise HTTPException(status_code=409, detail=f"Policy is already {data.status}.")
    policy.status = data.status
    audit(db, user, f"policy.{data.status}", "policy", str(policy.id), {})
    db.commit()
    return {"id": policy.id, "name": policy.name, "status": policy.status}


@app.get("/api/policies")
def list_policies(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    query = select(Policy).where(Policy.organization_id == organization_id(user))
    if user.role in ("employee", "vendor"):
        policy_ids = select(Token.policy_id).where(Token.owner_id == user.id)
        query = query.where(Policy.id.in_(policy_ids))
    return db.scalars(query.order_by(Policy.id.desc())).all()


@app.post("/api/tokens/allocate")
def allocate_token(
    data: AllocationInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = organization_id(user)
    target = db.get(User, data.owner_id)
    policy = db.scalar(
        select(Policy).where(
            Policy.id == data.policy_id, Policy.organization_id == org_id
        ).with_for_update()
    )
    if target is None or target.organization_id != org_id or policy is None or policy.organization_id != org_id:
        raise HTTPException(status_code=404, detail="Employee or policy does not exist in this organization.")
    if target.id != policy.config.get("beneficiary_id"):
        raise HTTPException(status_code=422, detail="Allocation owner must match the policy beneficiary.")
    if data.amount > Decimal(policy.config["budget_remaining"]):
        raise HTTPException(status_code=422, detail="Allocation exceeds the policy budget.")
    if data.valid_until.tzinfo is None or data.valid_until <= datetime.now(timezone.utc):
        raise HTTPException(status_code=422, detail="Token expiry must be in the future.")
    if policy.status != "active":
        raise HTTPException(status_code=409, detail="Policy is not active.")
    policy_start = datetime.fromisoformat(policy.config["valid_from"])
    policy_expiry = datetime.fromisoformat(policy.config["valid_until"])
    if policy_start.tzinfo is None:
        policy_start = policy_start.replace(tzinfo=timezone.utc)
    if policy_expiry.tzinfo is None:
        policy_expiry = policy_expiry.replace(tzinfo=timezone.utc)
    if data.valid_until <= policy_start or data.valid_until > policy_expiry:
        raise HTTPException(status_code=422, detail="Token validity must end within the policy window.")
    treasury = db.scalar(
        select(PlatformSetting)
        .where(PlatformSetting.key == "treasury_balance")
        .with_for_update()
    )
    treasury_balance = Decimal(str(treasury.value["value"])) if treasury else Decimal("0")
    if treasury is None or data.amount > treasury_balance:
        raise HTTPException(status_code=409, detail="Simulated treasury has insufficient available funds.")
    treasury.value = {"value": str(treasury_balance - data.amount)}
    token = Token(
        token_uid=str(uuid.uuid4()),
        organization_id=org_id, owner_id=target.id, policy_id=policy.id,
        initial_amount=data.amount, remaining=data.amount, valid_until=data.valid_until,
    )
    policy.config = {
        **policy.config,
        "budget_remaining": str(Decimal(policy.config["budget_remaining"]) - data.amount),
    }
    db.add(token)
    db.flush()
    tx = append_transaction(
        db, org_id, "issuance", data.amount, "treasury", f"token:{token.token_uid}",
        "settled", user.id, token
    )
    audit(db, user, "token.issued", "transaction", str(tx.id), {"owner_id": target.id})
    db.commit()
    return {"token_uid": token.token_uid, "remaining": str(token.remaining), "valid_until": iso_utc(token.valid_until)}


@app.get("/api/tokens")
def list_tokens(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    query = select(Token).where(Token.organization_id == organization_id(user))
    if user.role in ("employee", "vendor"):
        query = query.where(Token.owner_id == user.id)
    return [
        {"token_uid": token.token_uid, "owner_id": token.owner_id,
         "policy": db.get(Policy, token.policy_id).name,
         "initial_amount": str(token.initial_amount), "remaining": str(token.remaining),
         "status": token.status, "valid_until": iso_utc(token.valid_until)}
        for token in db.scalars(query.order_by(Token.id.desc())).all()
    ]


@app.post("/api/tokens/{token_uid}/transfer")
def transfer_token(
    token_uid: str,
    data: TokenTransferInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    org_id = organization_id(user)
    token = db.scalar(
        select(Token).where(
            Token.token_uid == token_uid, Token.organization_id == org_id
        ).with_for_update()
    )
    if token is None or token.status != "active":
        raise HTTPException(status_code=404, detail="Active token was not found.")
    target = db.get(User, data.new_owner_id)
    if target is None or target.organization_id != org_id or target.role != "employee":
        raise HTTPException(status_code=404, detail="Destination must be an employee in this organization.")
    policy = db.scalar(
        select(Policy).where(
            Policy.id == token.policy_id, Policy.organization_id == org_id
        ).with_for_update()
    )
    if (
        target.id == token.owner_id
        or token.remaining <= 0
        or policy is None
        or policy.status != "active"
        or policy.config.get("milestone_required", False)
    ):
        raise HTTPException(status_code=409, detail="Token is not eligible for transfer.")
    expiry = token.valid_until
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    if expiry <= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="Expired tokens cannot be transferred.")
    source_owner = db.get(User, token.owner_id)
    if source_owner is None or source_owner.role != "employee":
        raise HTTPException(status_code=409, detail="Only employee expense allocations can be transferred.")
    remaining = token.remaining
    policy_expiry = datetime.fromisoformat(policy.config["valid_until"])
    if policy_expiry.tzinfo is None:
        policy_expiry = policy_expiry.replace(tzinfo=timezone.utc)
    new_config = {
        **policy.config,
        "beneficiary_id": target.id,
        "budget": str(token.initial_amount),
        "budget_remaining": "0.00",
        "spent": str(token.initial_amount - remaining),
        "max_transaction": str(min(Decimal(policy.config["max_transaction"]), token.initial_amount)),
        "valid_until": min(policy_expiry, expiry).isoformat(),
    }
    replacement_policy = Policy(
        organization_id=org_id,
        name=f"{policy.name} — transferred allocation",
        config=new_config,
        status="active",
    )
    db.add(replacement_policy)
    db.flush()
    token.owner_id = target.id
    token.policy_id = replacement_policy.id
    tx = append_transaction(
        db, org_id, "token_transfer", remaining,
        f"employee:{source_owner.id}", f"employee:{target.id}",
        "settled", user.id, token,
    )
    audit(db, user, "token.transferred", "transaction", str(tx.id),
          {"from_user": source_owner.id, "to_user": target.id})
    db.commit()
    return {"token_uid": token.token_uid, "new_owner_id": target.id, "remaining": str(remaining),
            "transaction": transaction_dict(tx)}


def exception_dict(item: PaymentException) -> dict:
    return {
        "id": item.id,
        "transaction_id": item.transaction_id,
        "requester_id": item.requester_id,
        "justification": item.justification,
        "decision_reason": item.decision_reason,
        "status": item.status,
        "created_at": iso_utc(item.created_at),
    }


@app.post("/api/exceptions")
def request_payment_exception(
    data: ExceptionInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("employee")),
):
    org_id = organization_id(user)
    tx = db.scalar(
        select(LedgerTransaction).where(
            LedgerTransaction.id == data.transaction_id,
            LedgerTransaction.organization_id == org_id,
            LedgerTransaction.actor_id == user.id,
            LedgerTransaction.kind == "payment_attempt",
            LedgerTransaction.status == "rejected",
        )
    )
    if tx is None or tx.reason not in (
        "Merchant is not on the approved list.",
        "Merchant category is not authorized.",
    ):
        raise HTTPException(status_code=422, detail="Only eligible merchant policy rejections can be escalated.")
    if db.scalar(select(PaymentException).where(PaymentException.transaction_id == tx.id)):
        raise HTTPException(status_code=409, detail="An exception request already exists for this attempt.")
    item = PaymentException(
        organization_id=org_id, transaction_id=tx.id, requester_id=user.id,
        justification=data.justification.strip(),
    )
    db.add(item)
    db.flush()
    audit(db, user, "payment_exception.requested", "exception", str(item.id), {"transaction_id": tx.id})
    db.commit()
    return exception_dict(item)


@app.get("/api/exceptions")
def list_payment_exceptions(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    query = select(PaymentException).where(
        PaymentException.organization_id == organization_id(user)
    )
    if user.role == "employee":
        query = query.where(PaymentException.requester_id == user.id)
    elif user.role != "finance":
        raise HTTPException(status_code=403, detail="Your role cannot view exception requests.")
    return [
        {**exception_dict(item), "transaction": transaction_dict(db.get(LedgerTransaction, item.transaction_id))}
        for item in db.scalars(query.order_by(PaymentException.id.desc())).all()
    ]


@app.post("/api/exceptions/{exception_id}/decision")
def decide_payment_exception(
    exception_id: int,
    data: ExceptionDecision,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    item = db.scalar(
        select(PaymentException).where(
            PaymentException.id == exception_id,
            PaymentException.organization_id == organization_id(user),
        ).with_for_update()
    )
    if item is None or item.status != "pending":
        raise HTTPException(status_code=409, detail="Pending exception request was not found.")
    original = db.get(LedgerTransaction, item.transaction_id)
    settlement = None
    if data.approved:
        if (
            original is None
            or original.organization_id != item.organization_id
            or original.actor_id != item.requester_id
            or original.kind != "payment_attempt"
            or original.status != "rejected"
            or original.reason not in (
                "Merchant is not on the approved list.",
                "Merchant category is not authorized.",
            )
            or original.amount <= 0
        ):
            raise HTTPException(status_code=409, detail="Original payment attempt is not eligible for approval.")
        token = db.scalar(
            select(Token).where(
                Token.id == original.token_id,
                Token.organization_id == item.organization_id,
            ).with_for_update()
        ) if original and original.token_id else None
        if token is None or token.owner_id != original.actor_id or token.status != "active":
            raise HTTPException(status_code=409, detail="Token is no longer eligible for an exception.")
        policy = db.scalar(
            select(Policy).where(
                Policy.id == token.policy_id,
                Policy.organization_id == item.organization_id,
            ).with_for_update()
        )
        merchant_code = original.to_account.removeprefix("merchant:")
        merchant = db.scalar(
            select(Merchant).where(
                Merchant.organization_id == item.organization_id,
                Merchant.merchant_code == merchant_code,
                Merchant.verified.is_(True),
            )
        )
        now = datetime.now(timezone.utc)
        valid_from = datetime.fromisoformat(policy.config["valid_from"]) if policy else now
        valid_until = datetime.fromisoformat(policy.config["valid_until"]) if policy else now
        token_valid_until = token.valid_until
        if valid_from.tzinfo is None:
            valid_from = valid_from.replace(tzinfo=timezone.utc)
        if valid_until.tzinfo is None:
            valid_until = valid_until.replace(tzinfo=timezone.utc)
        if token_valid_until.tzinfo is None:
            token_valid_until = token_valid_until.replace(tzinfo=timezone.utc)
        spendable_budget = (
            Decimal(policy.config["budget"]) - Decimal(policy.config.get("spent", "0"))
            if policy else Decimal("0")
        )
        if policy is None or policy.status != "active":
            raise HTTPException(status_code=409, detail="Policy is no longer active.")
        if policy.config["beneficiary_id"] != token.owner_id:
            raise HTTPException(status_code=409, detail="Policy beneficiary does not own this token.")
        if policy.config.get("milestone_required", False):
            raise HTTPException(status_code=409, detail="Milestone payment exceptions require the invoice workflow.")
        if now < valid_from or now >= valid_until or token_valid_until <= now:
            raise HTTPException(status_code=409, detail="Policy or token validity window has expired.")
        if merchant is None:
            raise HTTPException(status_code=409, detail="Merchant must be registered and Finance-verified.")
        if original.amount > Decimal(policy.config["max_transaction"]):
            raise HTTPException(status_code=409, detail="Payment exceeds the policy transaction limit.")
        if original.amount > spendable_budget:
            raise HTTPException(status_code=409, detail="Payment exceeds the remaining policy budget.")
        if original.amount > token.remaining:
            raise HTTPException(status_code=409, detail="Payment exceeds the remaining token balance.")
        token.remaining -= original.amount
        policy.config = {
            **policy.config,
            "spent": str(Decimal(policy.config.get("spent", "0")) + original.amount),
        }
        settlement = append_transaction(
            db, item.organization_id, "payment_exception_settlement", original.amount,
            f"token:{token.token_uid}", f"merchant:{merchant.merchant_code}",
            "settled", user.id, token,
        )
        audit(db, user, "payment_exception.settled", "transaction", str(settlement.id),
              {"exception_id": item.id, "original_attempt_id": original.id})
    item.status = "approved" if data.approved else "rejected"
    item.reviewer_id = user.id
    item.decision_reason = data.reason.strip()
    item.reviewed_at = datetime.now(timezone.utc)
    audit(db, user, f"payment_exception.{item.status}", "exception", str(item.id), {})
    db.commit()
    return {
        "exception": exception_dict(item),
        "settlement": transaction_dict(settlement) if settlement else None,
    }


@app.get("/api/employees")
def list_employees(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    users = db.scalars(
        select(User).where(
            User.organization_id == organization_id(user),
            User.role.in_(("employee", "vendor")),
        ).order_by(User.full_name)
    ).all()
    return [
        {"id": person.id, "email": person.email, "full_name": person.full_name,
         "role": person.role, "is_active": person.is_active}
        for person in users
    ]


@app.post("/api/employees")
def create_employee(
    data: EmployeeInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    org_id = organization_id(user)
    email = data.email.strip().lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="That email is already registered.")
    from app.security import hash_password

    employee = User(
        email=email, full_name=data.full_name.strip(), password_hash=hash_password(data.password),
        role="employee", organization_id=org_id,
    )
    db.add(employee)
    db.flush()
    audit(db, user, "employee.created", "user", str(employee.id), {"role": "employee"})
    db.commit()
    return {"id": employee.id, "email": employee.email, "full_name": employee.full_name, "role": employee.role}


@app.post("/api/vendors")
def create_vendor(
    data: EmployeeInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    org_id = organization_id(user)
    email = data.email.strip().lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="That email is already registered.")
    from app.security import hash_password

    vendor = User(
        email=email,
        full_name=data.full_name.strip(),
        password_hash=hash_password(data.password),
        role="vendor",
        organization_id=org_id,
    )
    db.add(vendor)
    db.flush()
    audit(db, user, "vendor.created", "user", str(vendor.id), {"role": "vendor"})
    db.commit()
    return {"id": vendor.id, "email": vendor.email, "full_name": vendor.full_name, "role": vendor.role}


@app.patch("/api/users/{user_id}/access")
def set_user_access(
    user_id: int,
    data: AccountAccessInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    person = db.get(User, user_id)
    if (
        person is None
        or person.organization_id != organization_id(user)
        or person.role not in ("employee", "vendor")
    ):
        raise HTTPException(status_code=404, detail="That person is not in this organization.")
    person.is_active = data.is_active
    audit(db, user, "account.access_changed", "user", str(person.id), {"is_active": data.is_active})
    db.commit()
    return {"id": person.id, "email": person.email, "is_active": person.is_active}


@app.get("/api/audit")
def list_audit(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin", "super_admin")),
):
    statement = select(AuditEvent).order_by(AuditEvent.id.desc()).limit(200)
    if user.role != "super_admin":
        statement = statement.where(AuditEvent.organization_id == organization_id(user))
    rows = db.scalars(statement).all()
    actor_ids = {row.actor_id for row in rows if row.actor_id is not None}
    actors = {
        person.id: person.full_name
        for person in db.scalars(select(User).where(User.id.in_(actor_ids))).all()
    } if actor_ids else {}
    org_ids = {row.organization_id for row in rows if row.organization_id is not None}
    org_names = {
        org.id: org.name
        for org in db.scalars(select(Organization).where(Organization.id.in_(org_ids))).all()
    } if org_ids else {}
    return [
        {
            "id": row.id,
            "action": row.action,
            "object_type": row.object_type,
            "object_id": row.object_id,
            "actor_name": actors.get(row.actor_id, "System"),
            "organization_name": org_names.get(row.organization_id) if row.organization_id is not None else None,
            "created_at": iso_utc(row.created_at),
        }
        for row in rows
    ]


@app.patch("/api/merchants/{merchant_id}/verify")
def verify_merchant(
    merchant_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    merchant.verified = True
    audit(db, user, "merchant.verified", "merchant", str(merchant.id), {})
    db.commit()
    return {"id": merchant.id, "verified": merchant.verified}


@app.get("/api/platform/settings")
def get_platform_settings(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    return {setting.key: setting.value for setting in db.scalars(select(PlatformSetting)).all()}


@app.patch("/api/platform/settings")
def update_platform_settings(
    data: PlatformSettingsInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    values = data.model_dump()
    values["treasury_balance"] = format(data.treasury_balance, ".2f")
    for key, value in values.items():
        setting = db.scalar(
            select(PlatformSetting).where(PlatformSetting.key == key).with_for_update()
        )
        if setting is None:
            db.add(PlatformSetting(key=key, value={"value": value}))
        else:
            setting.value = {"value": value}
    audit(db, user, "platform.settings_updated", "platform", "settings", {"keys": list(values)})
    db.commit()
    return {key: {"value": value} for key, value in values.items()}


@app.patch("/api/organizations/{org_id}/subscription")
def update_subscription(
    org_id: int,
    data: OrganizationSettingsInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("super_admin")),
):
    org = db.get(Organization, org_id)
    if org is None:
        raise HTTPException(status_code=404, detail="Organization was not found.")
    org.plan, org.status = data.plan, data.status
    audit(db, user, "organization.subscription_updated", "organization", str(org.id), data.model_dump())
    db.commit()
    return {"id": org.id, "name": org.name, "plan": org.plan, "status": org.status}
