import csv
import io
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated
from urllib.parse import urlsplit, urlunsplit

from fastapi import Depends, FastAPI, Form, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import OAuth2PasswordRequestForm
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db, require_postgresql, verify_database_connection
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
    MccCategoryInput,
    MerchantAllowInput,
    MerchantInput,
    MerchantPasswordInput,
    MerchantScanInput,
    MerchantStatusInput,
    MerchantUpdateInput,
    PolicyEventCompleteInput,
    PolicyMerchantsInput,
    OrganizationAdminInput,
    OrganizationInput,
    OrganizationSettingsInput,
    PasswordChangeInput,
    PaymentEvaluateInput,
    PaymentInput,
    PlatformSettingsInput,
    PolicyInput,
    PolicyStatusInput,
    AccountAccessInput,
    UserPasswordResetInput,
    LoginOutput,
    MfaInput,
    MfaResendInput,
    MfaResendOutput,
    TokenOutput,
    TokenTransferInput,
    UserOutput,
)
from app.security import create_access_token, create_mfa_token, read_token_claims, verify_password

settings = get_settings()
limiter = Limiter(key_func=get_remote_address, default_limits=[settings.rate_limit])


@asynccontextmanager
async def lifespan(_app: FastAPI):
    require_postgresql()
    # Real connectivity check only when running against PostgreSQL (not pytest SQLite).
    if get_settings().database_url.startswith("postgresql"):
        verify_database_connection()
    yield


app = FastAPI(
    title="Project E-Rupee API",
    description="Local simulated programmable e₹ middleware. Not an RBI/CBDC integration.",
    version="0.1.0",
    lifespan=lifespan,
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
# Insurance API is disabled for now (routes live in app.insurance_api if re-enabled).


def organization_id(user: User) -> int:
    return require_org(user)


def iso_utc(value: datetime | None) -> str | None:
    """Serialize as an explicit UTC ISO-8601 string.

    Some drivers return naive datetimes that are UTC; without a timezone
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
    week_stats: dict = {
        day: {
            "count": 0,
            "amount": Decimal("0"),
            "rejected": 0,
            "escrow": 0,
            "exceptions": 0,
        }
        for day in week
    }
    payments_this_month = 0
    for tx in transactions:
        if tx.kind not in _PAYMENT_KINDS or tx.created_at is None:
            continue
        day = _as_utc(tx.created_at).date()
        amount = Decimal(str(tx.amount or 0))
        if day in week_stats:
            if tx.status == "settled":
                week_stats[day]["count"] += 1
                week_stats[day]["amount"] += amount
                if tx.kind == "escrow_release":
                    week_stats[day]["escrow"] += 1
                elif tx.kind == "payment_exception_settlement":
                    week_stats[day]["exceptions"] += 1
            elif tx.status == "rejected":
                week_stats[day]["rejected"] += 1
        if (
            tx.status == "settled"
            and day >= month_start
            and day.month == today.month
            and day.year == today.year
        ):
            payments_this_month += 1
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
            {
                "date": day.isoformat(),
                "label": day.strftime("%a"),
                "count": week_stats[day]["count"],
                "amount": f"{week_stats[day]['amount']:.2f}",
                "rejected": week_stats[day]["rejected"],
                "escrow": week_stats[day]["escrow"],
                "exceptions": week_stats[day]["exceptions"],
            }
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
def health(db: Session = Depends(get_db)):
    """Liveness + real PostgreSQL connectivity check (no mock)."""
    from sqlalchemy import text

    require_postgresql()
    settings = get_settings()
    db_name = db.execute(text("SELECT current_database()")).scalar()
    db_user = db.execute(text("SELECT current_user")).scalar()
    org_count = db.execute(text("SELECT COUNT(*) FROM organizations")).scalar()
    user_count = db.execute(text("SELECT COUNT(*) FROM users")).scalar()
    merchant_count = db.execute(text("SELECT COUNT(*) FROM merchants")).scalar()
    return {
        "status": "ok",
        "database": {
            "connected": True,
            "engine": "postgresql",
            "name": db_name,
            "user": db_user,
            "organizations": org_count,
            "users": user_count,
            "merchants": merchant_count,
        },
    }


@app.get("/api/auth/captcha")
@limiter.limit("30/minute")
def auth_captcha(request: Request, response: Response):
    from app.captcha import issue

    response.headers["Cache-Control"] = "no-store"
    challenge_id, _answer, image_png = issue()
    return {"captcha_id": challenge_id, "image_png": image_png}


@app.post("/api/auth/login", response_model=LoginOutput)
@limiter.limit("10/minute")
def login(
    request: Request,
    response: Response,
    form: Annotated[OAuth2PasswordRequestForm, Depends()],
    captcha_answer: Annotated[str, Form()] = "",
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store"
    user = db.scalar(select(User).where(func.lower(User.email) == form.username.lower()))
    password_ok = user is not None and verify_password(form.password, user.password_hash)
    if not captcha_answer.strip():
        record_failed_login()
        raise HTTPException(status_code=400, detail="Captcha is required.")
    if user is None or not user.is_active or not password_ok:
        record_failed_login()
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    from app.email_otp import issue_and_deliver, mask_email

    _code, delivery = issue_and_deliver(user_id=user.id, to_email=user.email, full_name=user.full_name)
    if not delivery.sent:
        raise HTTPException(status_code=503, detail=delivery.detail)
    return LoginOutput(
        mfa_required=True,
        mfa_token=create_mfa_token(user, "mfa_verify"),
        email_hint=mask_email(user.email),
        delivery_mode="smtp",
    )


def _mfa_user_from_token(mfa_token: str, db: Session) -> User:
    claims = read_token_claims(mfa_token)
    if claims.get("purpose") != "mfa_verify":
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.")
    try:
        user_id = int(claims.get("sub", ""))
    except (TypeError, ValueError):
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.") from None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.")
    return user


@app.post("/api/auth/mfa", response_model=TokenOutput)
@limiter.limit("8/minute")
def confirm_mfa(data: MfaInput, request: Request, response: Response, db: Session = Depends(get_db)):
    from app.email_otp import verify_code

    response.headers["Cache-Control"] = "no-store"
    user = _mfa_user_from_token(data.mfa_token, db)
    code_ok = verify_code(user.id, data.code)
    # #region agent log
    try:
        import json
        from pathlib import Path
        with Path(r"d:\AI SAMRAT\25-10-2026\ERP_DUMMY\.cursor\debug-f66c1b.log").open("a", encoding="utf-8") as _log:
            _log.write(json.dumps({"sessionId": "f66c1b", "runId": "post-fix", "hypothesisId": "F", "location": "main.py:mfa", "message": "second step", "data": {"purpose": "mfa_verify", "active": True, "code_len": len(data.code), "code_ok": code_ok}, "timestamp": int(time.time() * 1000)}) + "\n")
    except Exception:
        pass
    # #endregion
    if not code_ok:
        record_failed_login()
        raise HTTPException(status_code=401, detail="That email verification code is incorrect or has expired.")
    return {"access_token": create_access_token(user)}


@app.post("/api/auth/mfa/resend", response_model=MfaResendOutput)
@limiter.limit("4/minute")
def resend_mfa(data: MfaResendInput, request: Request, response: Response, db: Session = Depends(get_db)):
    from app.email_otp import issue_and_deliver, mask_email

    response.headers["Cache-Control"] = "no-store"
    user = _mfa_user_from_token(data.mfa_token, db)
    _code, delivery = issue_and_deliver(user_id=user.id, to_email=user.email, full_name=user.full_name)
    if not delivery.sent:
        raise HTTPException(status_code=503, detail=delivery.detail)
    return MfaResendOutput(email_hint=mask_email(user.email), delivery_mode="smtp")


@app.get("/api/auth/me", response_model=UserOutput)
def me(user: Annotated[User, Depends(current_user)], db: Session = Depends(get_db)):
    from app.immutable_accounts import is_immutable_account

    org = db.get(Organization, user.organization_id) if user.organization_id is not None else None
    return UserOutput(
        id=user.id, email=user.email, full_name=user.full_name, role=user.role,
        organization_id=user.organization_id, organization_name=org.name if org else None,
        credentials_immutable=is_immutable_account(user),
    )


@app.post("/api/auth/change-password")
def change_password(
    data: PasswordChangeInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    from app.immutable_accounts import is_immutable_account

    if is_immutable_account(user):
        raise HTTPException(
            status_code=403,
            detail="This account is immutable. Change SUPERADMIN_* or FINANCE_* in .env, then run: python -m app.seed --reset-passwords",
        )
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
    cin = data.cin_number.strip().upper()
    gst = data.gst_number.strip().upper()
    if db.scalar(select(Organization).where(func.upper(Organization.cin_number) == cin)):
        raise HTTPException(status_code=409, detail="An organization with that CIN number already exists.")
    if db.scalar(select(Organization).where(func.upper(Organization.gst_number) == gst)):
        raise HTTPException(status_code=409, detail="An organization with that GST number already exists.")
    org = Organization(name=data.name.strip(), cin_number=cin, gst_number=gst)
    db.add(org)
    db.flush()
    audit(
        db,
        user,
        "organization.created",
        "organization",
        str(org.id),
        {"name": org.name, "cin_number": org.cin_number, "gst_number": org.gst_number},
    )
    db.commit()
    return {
        "id": org.id,
        "name": org.name,
        "status": org.status,
        "cin_number": org.cin_number,
        "gst_number": org.gst_number,
    }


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


@app.get("/api/workspace")
def workspace(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    if user.role == "super_admin":
        raise HTTPException(status_code=403, detail="Super admin uses the platform pages.")
    from app.expiry import process_org_expiries
    from app.workspace import workspace_for

    # Expired allocations auto-return unspent funds to the company wallet.
    if user.organization_id is not None:
        process_org_expiries(db, user.organization_id, user.id)
        db.commit()
    return workspace_for(db, user)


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
    """Programmable e₹ payment gateway.

    Decision order: idempotency → allocation → beneficiary → merchant → category →
    balance/cap → validity → approval threshold → settle (ledger + Ed25519 + audit).
    History is immutable: attempts and settlements are append-only.
    """
    from app.gateway import run_payment_gateway
    from app.merchant_codes import code_from_scan

    try:
        merchant_code = code_from_scan(data.merchant_code)
    except ValueError:
        raise HTTPException(status_code=422, detail="This QR code is not a merchant code issued by the platform.") from None

    result = run_payment_gateway(
        db,
        user=user,
        token_uid=data.token_uid,
        merchant_code=merchant_code,
        amount=data.amount,
        description=data.description,
        idempotency_key=data.idempotency_key,
    )
    tx = db.get(LedgerTransaction, result.transaction_id) if result.transaction_id else None
    body = result.body(transaction_dict(tx) if tx else None)
    db.commit()
    return JSONResponse(status_code=result.http_status, content=body)


@app.post("/api/payments/evaluate")
def evaluate_payment_rules(
    data: PaymentEvaluateInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance", "employee")),
):
    """Admin/employee dry-run: rule-by-rule outcome without moving funds."""
    from app.merchant_codes import code_from_scan
    from app.models import PaymentEvaluation
    from app.rule_engine import plan_funding, rupees_to_paise

    org_id = organization_id(user)
    actor = user
    if data.employee_id and user.role in ("org_admin", "finance"):
        actor = db.get(User, data.employee_id)
        if actor is None or actor.organization_id != org_id or actor.role != "employee":
            raise HTTPException(status_code=404, detail="Employee was not found in this organization.")
    elif user.role != "employee":
        raise HTTPException(status_code=422, detail="Provide employee_id for admin dry-runs.")

    try:
        merchant_code = code_from_scan(data.merchant_code)
    except ValueError:
        # Allow registered VPA / UPI payee lookup for dry-run.
        merchant_code = data.merchant_code.strip()

    from sqlalchemy import or_

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.organization_id == org_id,
            or_(
                Merchant.merchant_code == merchant_code,
                func.lower(Merchant.upi_vpa) == merchant_code.lower(),
            ),
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant is not registered for this organization.")

    amount_paise = rupees_to_paise(data.amount)
    location = data.device_location.model_dump(mode="json") if data.device_location else None
    decision = plan_funding(
        db=db,
        user=actor,
        merchant=merchant,
        amount_paise=amount_paise,
        token_uid=data.token_uid,
        device_location=location,
    )
    row = PaymentEvaluation(
        organization_id=org_id,
        actor_id=user.id,
        dry_run=True,
        approved=decision.approved,
        code=decision.code,
        amount_paise=amount_paise,
        merchant_code=merchant.merchant_code,
        decision=decision.to_dict(),
    )
    db.add(row)
    audit(db, user, "payment.evaluated", "payment_evaluation", "dry-run", {
        "code": decision.code, "approved": decision.approved, "merchant": merchant.merchant_code,
    })
    db.commit()
    return decision.to_dict()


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
    """Sweep expired allocations; unspent balances return to the company wallet."""
    from app.expiry import process_org_expiries

    org_id = organization_id(user)
    result = process_org_expiries(db, org_id, user.id)
    db.commit()
    return result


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
    """Register a merchant. Starts Pending. Creates receiving account atomically (simulation)."""
    from app.merchant_registry import serialize_merchant
    from app.rule_engine import validate_lat_lng, validate_pin_code, validate_vpa
    from app.security import hash_password

    org_id = organization_id(user)
    code = data.merchant_code.strip().upper()
    if data.idempotency_key:
        prior = db.scalar(
            select(Merchant).where(
                Merchant.organization_id == org_id,
                Merchant.idempotency_key == data.idempotency_key,
            )
        )
        if prior is not None:
            return serialize_merchant(prior)
    existing = db.scalar(
        select(Merchant).where(Merchant.organization_id == org_id, Merchant.merchant_code == code)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="A merchant with this internal code already exists.")
    mcc = (data.mcc or "").strip()
    if mcc and (len(mcc) != 4 or not mcc.isdigit()):
        raise HTTPException(status_code=422, detail="Reference MCC must be a 4-digit code or left blank.")
    try:
        pin = validate_pin_code(data.pin_code)
        vpa = validate_vpa(data.upi_vpa)
        lat, lng = validate_lat_lng(data.latitude, data.longitude)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    name = data.name.strip()
    if pin:
        clash_name = db.scalar(
            select(Merchant).where(
                Merchant.organization_id == org_id,
                func.lower(Merchant.name) == name.lower(),
                Merchant.pin_code == pin,
            )
        )
        if clash_name is not None:
            raise HTTPException(status_code=409, detail="A merchant with this name already exists at this PIN code.")
    if vpa:
        clash_vpa = db.scalar(select(Merchant).where(func.lower(Merchant.upi_vpa) == vpa))
        if clash_vpa is not None:
            raise HTTPException(status_code=409, detail="This UPI VPA is already linked to another merchant.")
    merchant = Merchant(
        organization_id=org_id,
        merchant_code=code,
        provider_merchant_id=(data.provider_merchant_id or "").strip() or None,
        name=name,
        category=data.category,
        mcc=mcc,
        mcc_channel_verified=False,
        city=(data.city or "").strip() or None,
        pin_code=pin,
        address=(data.address or "").strip() or None,
        payment_provider=(data.payment_provider or "").strip() or None,
        upi_vpa=vpa,
        lat=lat,
        lng=lng,
        receiving_account=f"merchant-recv:{org_id}:{code}",
        password_hash=hash_password(data.password) if data.password else None,
        idempotency_key=data.idempotency_key,
        data_source="admin_entry",
        verification_status="PENDING_VERIFICATION",
        company_approval="PENDING",
        is_active=True,
        verified=False,
    )
    db.add(merchant)
    db.flush()
    audit(db, user, "merchant.created", "merchant", str(merchant.id), {
        "code": merchant.merchant_code, "category": merchant.category, "pending_verification": True,
        "receiving_account": merchant.receiving_account,
    })
    db.commit()
    return serialize_merchant(merchant)


@app.get("/api/merchants")
def list_merchants(
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    from app.merchant_registry import serialize_merchant

    org_id = organization_id(user)
    rows = db.scalars(
        select(Merchant).where(Merchant.organization_id == org_id).order_by(Merchant.name)
    ).all()
    payload = [serialize_merchant(merchant) for merchant in rows]
    if category:
        payload = [row for row in payload if row["category"] == category]
    if q:
        needle = q.strip().lower()
        payload = [
            row for row in payload
            if needle in row["name"].lower()
            or needle in row["code"].lower()
            or needle in (row.get("city") or "").lower()
            or needle in (row.get("address") or "").lower()
        ]
    return payload


@app.get("/api/merchants/catalog")
def merchant_catalog(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.merchant_codes import OVERALL_MERCHANTS
    from app.merchant_registry import merchant_is_payable, serialize_merchant

    existing = {
        merchant.merchant_code: merchant
        for merchant in db.scalars(
            select(Merchant).where(Merchant.organization_id == organization_id(user))
        ).all()
    }
    return [
        {
            "code": item["code"],
            "name": existing[item["code"]].name if item["code"] in existing else item["name"],
            "mcc": item.get("mcc"),
            "mcc_channel_verified": False,
            "category": item.get("category"),
            "city": item.get("city"),
            "address": item.get("address"),
            "id": existing[item["code"]].id if item["code"] in existing else None,
            "allowed": bool(existing.get(item["code"]) and merchant_is_payable(existing[item["code"]])),
            "merchant": serialize_merchant(existing[item["code"]]) if item["code"] in existing else None,
            "provider_merchant_id": None,
            "note": "Reference MCC only; provider MID unknown until verified.",
        }
        for item in OVERALL_MERCHANTS
    ]


@app.post("/api/merchants/allow")
def allow_merchant(
    data: MerchantAllowInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance")),
):
    """Finance may import a catalog candidate and approve it (no invented MID)."""
    from app.merchant_codes import catalog_entry
    from app.merchant_registry import apply_catalog_defaults, serialize_merchant

    item = catalog_entry(data.merchant_code.strip())
    if item is None:
        raise HTTPException(status_code=422, detail="That code is not one of the merchant codes set on the platform.")
    org_id = organization_id(user)
    merchant = db.scalar(
        select(Merchant).where(
            Merchant.organization_id == org_id, Merchant.merchant_code == item["code"]
        )
    )
    if merchant is None:
        merchant = Merchant(
            organization_id=org_id,
            merchant_code=item["code"],
            name=item["name"],
            mcc=str(item.get("mcc") or ""),
            verified=False,
        )
        db.add(merchant)
        db.flush()
    apply_catalog_defaults(merchant, item)
    merchant.verification_status = "VERIFIED"
    merchant.company_approval = "APPROVED"
    merchant.is_active = True
    merchant.verified = True
    merchant.mcc_channel_verified = False
    merchant.provider_merchant_id = None
    audit(db, user, "merchant.allowed", "merchant", str(merchant.id), {
        "code": merchant.merchant_code,
        "provider_merchant_id_set": False,
        "mcc_channel_verified": False,
    })
    db.commit()
    return serialize_merchant(merchant)


@app.get("/api/merchants/{merchant_id}/qr")
def merchant_qr(
    merchant_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    from app.merchant_codes import qr_payload

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    from app.merchant_registry import merchant_is_payable

    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    if not merchant_is_payable(merchant):
        raise HTTPException(status_code=409, detail="Verify and approve this merchant before sharing its QR code.")
    return {
        "id": merchant.id,
        "code": merchant.merchant_code,
        "name": merchant.name,
        "payload": qr_payload(merchant.merchant_code),
    }


@app.post("/api/merchants/resolve")
def resolve_merchant(
    data: MerchantScanInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("employee")),
):
    """Resolve signed app QR, merchant ID, registered VPA, or UPI payee VPA (lookup only — no real UPI)."""
    from app.merchant_codes import code_from_scan
    from app.rule_engine import validate_vpa
    from sqlalchemy import or_

    org_id = organization_id(user)
    raw = data.code.strip()
    merchant = None
    try:
        code = code_from_scan(raw)
        merchant = db.scalar(
            select(Merchant).where(Merchant.organization_id == org_id, Merchant.merchant_code == code)
        )
    except ValueError:
        # UPI QR / VPA lookup — ignore amount/category in payload; VPA only.
        vpa = None
        if "pa=" in raw or "upi://" in raw.lower():
            match = re.search(r"(?:[?&]pa=|upi://pay\?pa=)([^&]+)", raw, flags=re.I)
            if match:
                vpa = match.group(1)
        else:
            try:
                vpa = validate_vpa(raw)
            except ValueError:
                vpa = None
        if not vpa:
            raise HTTPException(
                status_code=422,
                detail="Invalid QR, unknown merchant, or unregistered UPI VPA.",
            ) from None
        merchant = db.scalar(
            select(Merchant).where(
                Merchant.organization_id == org_id,
                or_(func.lower(Merchant.upi_vpa) == vpa.lower(), Merchant.merchant_code == vpa),
            )
        )
        if merchant is None:
            raise HTTPException(status_code=404, detail="Unregistered UPI VPA — cannot look up a simulated merchant.")
    from app.merchant_registry import merchant_is_payable, serialize_merchant_public

    if merchant is None or not merchant_is_payable(merchant):
        raise HTTPException(status_code=403, detail="Your organization admin has not approved this merchant for payments.")
    allowed: set[str] = set()
    now = datetime.now(timezone.utc)
    tokens = db.scalars(
        select(Token).where(
            Token.owner_id == user.id, Token.organization_id == org_id, Token.status == "active"
        )
    ).all()
    for owned in tokens:
        expiry = owned.valid_until if owned.valid_until.tzinfo else owned.valid_until.replace(tzinfo=timezone.utc)
        if expiry <= now:
            continue
        policy = db.get(Policy, owned.policy_id)
        if policy is None or policy.status != "active":
            continue
        from app.rule_engine import merchant_where_allowed

        ok, _code, _msg = merchant_where_allowed(policy.config or {}, merchant)
        if ok:
            allowed.add(merchant.merchant_code)
    if merchant.merchant_code not in allowed:
        raise HTTPException(status_code=403, detail="This merchant is not on your spending policy.")
    row = serialize_merchant_public(merchant)
    return {
        "code": merchant.merchant_code,
        "name": merchant.name,
        "mcc": merchant.mcc or None,
        "category": row["category_label"],
        "mcc_channel_verified": False,
        "pin_code": row.get("pin_code"),
        "simulated": True,
    }


@app.post("/api/policies")
def create_policy(
    data: PolicyInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.merchant_registry import merchant_is_payable
    from app.rule_engine import normalize_policy_config

    org_id = organization_id(user)
    beneficiary_ids = list(data.beneficiary_ids or [])
    if data.beneficiary_id:
        beneficiary_ids.append(data.beneficiary_id)
    beneficiary_ids = sorted(set(beneficiary_ids))
    if not beneficiary_ids:
        raise HTTPException(status_code=422, detail="Select at least one beneficiary.")
    beneficiaries = db.scalars(
        select(User).where(User.id.in_(beneficiary_ids), User.organization_id == org_id)
    ).all()
    if len(beneficiaries) != len(beneficiary_ids):
        raise HTTPException(status_code=404, detail="One or more policy beneficiaries are not in this organization.")
    roles = {person.role for person in beneficiaries}
    if roles - {"employee", "vendor"}:
        raise HTTPException(status_code=422, detail="Beneficiaries must be employees or vendors.")
    if data.milestone_required and roles != {"vendor"}:
        raise HTTPException(status_code=422, detail="Milestone policies require vendor beneficiaries.")
    if not data.milestone_required and (not data.merchant_ids and not data.allowed_mcc):
        raise HTTPException(status_code=422, detail="Expense policies require merchant IDs and/or MCC allow-lists.")
    if data.merchant_ids:
        approved_merchants = db.scalars(
            select(Merchant).where(
                Merchant.organization_id == org_id,
                Merchant.merchant_code.in_(data.merchant_ids),
            )
        ).all()
        if len(approved_merchants) != len(set(data.merchant_ids)) or any(
            not merchant_is_payable(merchant) for merchant in approved_merchants
        ):
            raise HTTPException(status_code=422, detail="Explicit merchant IDs must reference company-approved merchants.")
    blocked = set(data.blocked_merchant_ids or [])
    if blocked & set(data.merchant_ids or []):
        raise HTTPException(status_code=422, detail="A merchant cannot be both allowed and blocked.")
    if (
        data.valid_from.tzinfo is None
        or data.valid_until.tzinfo is None
        or data.valid_until <= data.valid_from
        or data.max_transaction > data.budget
    ):
        raise HTTPException(status_code=422, detail="Policy dates or transaction limit are inconsistent.")
    status = "active" if user.role == "finance" else "pending"
    raw = {
        "beneficiary_id": beneficiary_ids[0],
        "beneficiary_ids": beneficiary_ids,
        "merchant_ids": data.merchant_ids,
        "blocked_merchant_ids": data.blocked_merchant_ids,
        "allowed_mcc": data.allowed_mcc,
        "budget": str(data.budget),
        "budget_remaining": str(data.budget),
        "spent": "0.00",
        "max_transaction": str(data.max_transaction),
        "total_per_employee_cap": str(data.total_per_employee_cap or data.budget),
        "valid_from": data.valid_from.isoformat(),
        "valid_until": data.valid_until.isoformat(),
        "milestone_required": data.milestone_required,
        "events_required": data.events_required,
        "required_events": data.required_events,
        "auto_return_on_expiry": data.auto_return_on_expiry,
        "timezone": data.timezone,
        "weekly_window": data.weekly_window.model_dump() if data.weekly_window else None,
        "geofence": data.geofence.model_dump() if data.geofence else None,
        "version": 1,
    }
    try:
        config = normalize_policy_config(raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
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
    # Purpose denials (wrong merchant / category) are final — company money cannot
    # be spent outside the approved purpose even with a Finance exception.
    if tx is None or tx.reason not in (
        "Merchant is not on the approved list.",
        "Merchant category is not authorized.",
    ):
        raise HTTPException(
            status_code=422,
            detail="Purpose-restricted denials (wrong merchant or category) cannot be overridden. Company funds stay locked to the approved purpose.",
        )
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
        # Only amount-threshold PENDING_APPROVAL can settle here. Purpose denials never override.
        gateway_pending = (
            original is not None
            and original.status == "pending"
            and original.reason == "PENDING_APPROVAL"
        )
        if (
            original is None
            or original.organization_id != item.organization_id
            or original.actor_id != item.requester_id
            or original.kind != "payment_attempt"
            or original.amount <= 0
            or not gateway_pending
        ):
            raise HTTPException(
                status_code=409,
                detail="Only amount-threshold pending payments can be approved. Purpose restrictions cannot be overridden.",
            )
        from app.gateway import merchant_allowed_by_policy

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
        if merchant is None or not merchant_allowed_by_policy(policy.config or {}, merchant):
            raise HTTPException(
                status_code=409,
                detail="Merchant is outside the approved purpose allow-list. Settlement blocked.",
            )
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
              {"exception_id": item.id, "original_attempt_id": original.id, "purpose_rechecked": True})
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
    merchant_code = f"VEND-{vendor.id}"
    vendor_merchant = Merchant(
        organization_id=org_id,
        merchant_code=merchant_code,
        name=vendor.full_name,
        category="other",
        mcc="",
        city=None,
        receiving_account=f"merchant-recv:{org_id}:{merchant_code}",
        data_source="vendor_account",
        verification_status="PENDING_VERIFICATION",
        company_approval="PENDING",
        is_active=True,
        verified=False,
    )
    db.add(vendor_merchant)
    db.flush()
    audit(db, user, "vendor.created", "user", str(vendor.id), {"role": "vendor"})
    audit(db, user, "merchant.created", "merchant", str(vendor_merchant.id), {
        "code": merchant_code, "category": "other", "pending_verification": True,
        "vendor_id": vendor.id,
    })
    db.commit()
    return {
        "id": vendor.id, "email": vendor.email, "full_name": vendor.full_name,
        "role": vendor.role, "merchant_code": merchant_code,
    }


@app.post("/api/finance-users")
def create_finance_user(
    data: EmployeeInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    """Create a Finance team member scoped to the admin's organization."""
    org_id = organization_id(user)
    email = data.email.strip().lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="That email is already registered.")
    from app.security import hash_password

    finance_user = User(
        email=email,
        full_name=data.full_name.strip(),
        password_hash=hash_password(data.password),
        role="finance",
        organization_id=org_id,
    )
    db.add(finance_user)
    db.flush()
    audit(db, user, "finance.created", "user", str(finance_user.id), {"role": "finance"})
    db.commit()
    return {
        "id": finance_user.id,
        "email": finance_user.email,
        "full_name": finance_user.full_name,
        "role": finance_user.role,
    }


@app.patch("/api/users/{user_id}/access")
def set_user_access(
    user_id: int,
    data: AccountAccessInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin")),
):
    from app.immutable_accounts import is_immutable_account

    person = db.get(User, user_id)
    if (
        person is None
        or person.organization_id != organization_id(user)
        or person.role not in ("employee", "vendor", "finance")
    ):
        raise HTTPException(status_code=404, detail="That person is not in this organization.")
    if is_immutable_account(person):
        raise HTTPException(status_code=403, detail="This Finance account is managed by platform settings.")
    person.is_active = data.is_active
    audit(db, user, "account.access_changed", "user", str(person.id), {"is_active": data.is_active})
    db.commit()
    return {"id": person.id, "email": person.email, "is_active": person.is_active}


@app.post("/api/users/{user_id}/password")
def reset_user_password(
    user_id: int,
    data: UserPasswordResetInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "super_admin")),
):
    from app.immutable_accounts import is_immutable_account
    from app.security import hash_password

    person = db.get(User, user_id)
    if person is None:
        raise HTTPException(status_code=404, detail="That person was not found.")
    if is_immutable_account(person):
        raise HTTPException(
            status_code=403,
            detail="This account is immutable. Change SUPERADMIN_* or FINANCE_* in .env, then run: python -m app.seed --reset-passwords",
        )
    if user.role == "org_admin":
        if (
            person.organization_id != organization_id(user)
            or person.role not in ("employee", "vendor", "finance")
        ):
            raise HTTPException(status_code=404, detail="That person is not in this organization.")
    elif person.role != "org_admin":
        raise HTTPException(status_code=403, detail="Platform admin can only reset organization admin passwords.")
    person.password_hash = hash_password(data.password)
    person.provisioned_password = data.password
    audit(db, user, "account.password_reset", "user", str(person.id), {"email": person.email})
    db.commit()
    return {"id": person.id, "email": person.email, "password_set": True}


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


@app.patch("/api/merchants/{merchant_id}")
def update_merchant(
    merchant_id: int,
    data: MerchantUpdateInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.merchant_registry import serialize_merchant
    from app.rule_engine import validate_lat_lng, validate_pin_code, validate_vpa

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    try:
        if data.pin_code is not None:
            merchant.pin_code = validate_pin_code(data.pin_code)
        if data.upi_vpa is not None:
            vpa = validate_vpa(data.upi_vpa)
            if vpa:
                clash = db.scalar(
                    select(Merchant).where(func.lower(Merchant.upi_vpa) == vpa, Merchant.id != merchant.id)
                )
                if clash is not None:
                    raise HTTPException(status_code=409, detail="This UPI VPA is already linked to another merchant.")
            merchant.upi_vpa = vpa
        if data.latitude is not None or data.longitude is not None:
            lat, lng = validate_lat_lng(data.latitude, data.longitude)
            merchant.lat, merchant.lng = lat, lng
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    if data.name is not None:
        merchant.name = data.name.strip()
    if data.category is not None:
        merchant.category = data.category
    if data.mcc is not None:
        mcc = data.mcc.strip()
        if mcc and (len(mcc) != 4 or not mcc.isdigit()):
            raise HTTPException(status_code=422, detail="Reference MCC must be a 4-digit code or blank.")
        merchant.mcc = mcc
    if data.city is not None:
        merchant.city = data.city.strip() or None
    if data.address is not None:
        merchant.address = data.address.strip() or None
    if data.payment_provider is not None:
        merchant.payment_provider = data.payment_provider.strip() or None
    merchant.updated_at = datetime.now(timezone.utc)
    audit(db, user, "merchant.updated", "merchant", str(merchant.id), {})
    db.commit()
    return serialize_merchant(merchant)


@app.post("/api/merchants/{merchant_id}/password")
def reset_merchant_password(
    merchant_id: int,
    data: MerchantPasswordInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.security import hash_password

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    merchant.password_hash = hash_password(data.password)
    merchant.updated_at = datetime.now(timezone.utc)
    audit(db, user, "merchant.password_reset", "merchant", str(merchant.id), {})
    db.commit()
    return {"id": merchant.id, "password_set": True}


@app.get("/api/mcc-categories")
def list_mcc_categories(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.models import MccCategory
    from app.merchant_codes import CATEGORY_BY_MCC

    org_id = organization_id(user)
    rows = db.scalars(
        select(MccCategory).where(
            (MccCategory.organization_id == org_id) | (MccCategory.organization_id.is_(None))
        ).order_by(MccCategory.code)
    ).all()
    seeded = [{"code": code, "label": label, "seeded": True} for code, label in sorted(CATEGORY_BY_MCC.items())]
    custom = [{"code": row.code, "label": row.label, "seeded": False, "id": row.id} for row in rows]
    codes = {item["code"] for item in custom}
    return custom + [item for item in seeded if item["code"] not in codes]


@app.post("/api/mcc-categories")
def create_mcc_category(
    data: MccCategoryInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.models import MccCategory

    org_id = organization_id(user)
    existing = db.scalar(
        select(MccCategory).where(MccCategory.organization_id == org_id, MccCategory.code == data.code)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="That MCC code already exists for this organization.")
    row = MccCategory(organization_id=org_id, code=data.code, label=data.label.strip())
    db.add(row)
    db.flush()
    audit(db, user, "mcc.created", "mcc_category", row.code, {"label": row.label})
    db.commit()
    return {"id": row.id, "code": row.code, "label": row.label}


@app.post("/api/policies/{policy_id}/events/complete")
def complete_policy_event(
    policy_id: int,
    data: PolicyEventCompleteInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    from app.models import PolicyEventCompletion
    from app.rule_engine import EVENT_TYPES

    if data.event_type not in EVENT_TYPES:
        raise HTTPException(status_code=422, detail=f"event_type must be one of: {', '.join(sorted(EVENT_TYPES))}")
    org_id = organization_id(user)
    policy = db.scalar(
        select(Policy).where(Policy.id == policy_id, Policy.organization_id == org_id).with_for_update()
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Policy was not found.")
    required = (policy.config or {}).get("required_events") or []
    if data.event_type not in required and not (policy.config or {}).get("milestone_required"):
        raise HTTPException(status_code=422, detail="This event is not required by the policy.")
    existing = db.scalar(
        select(PolicyEventCompletion).where(
            PolicyEventCompletion.policy_id == policy_id,
            PolicyEventCompletion.event_type == data.event_type,
        )
    )
    if existing is not None:
        return {
            "id": existing.id, "event_type": existing.event_type,
            "completed_at": iso_utc(existing.completed_at), "already_completed": True,
        }
    row = PolicyEventCompletion(
        organization_id=org_id,
        policy_id=policy_id,
        event_type=data.event_type,
        completed_by_id=user.id,
        source=data.source.strip(),
        evidence_ref=data.evidence_ref.strip(),
    )
    db.add(row)
    db.flush()
    audit(db, user, "policy.event_completed", "policy", str(policy_id), {
        "event_type": data.event_type, "evidence_ref": data.evidence_ref,
    })
    db.commit()
    return {
        "id": row.id, "event_type": row.event_type, "completed_at": iso_utc(row.completed_at),
        "completed_by_id": user.id, "source": row.source, "evidence_ref": row.evidence_ref,
    }


@app.patch("/api/merchants/{merchant_id}/verify")
def verify_merchant(
    merchant_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin")),
):
    """Company-side verification. Does not invent a provider MID or claim channel MCC verification."""
    from app.merchant_registry import serialize_merchant

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    if not (merchant.receiving_account or "").strip():
        merchant.receiving_account = f"merchant-recv:{merchant.organization_id}:{merchant.merchant_code}"
    merchant.verification_status = "VERIFIED"
    merchant.verified = True
    merchant.verified_at = datetime.now(timezone.utc)
    merchant.mcc_channel_verified = False
    audit(db, user, "merchant.verified", "merchant", str(merchant.id), {
        "provider_merchant_id_set": bool(merchant.provider_merchant_id),
        "mcc_channel_verified": False,
    })
    db.commit()
    return serialize_merchant(merchant)


@app.patch("/api/merchants/{merchant_id}/status")
def update_merchant_status(
    merchant_id: int,
    data: MerchantStatusInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("finance", "org_admin")),
):
    from app.merchant_registry import serialize_merchant

    if data.action in {"approve", "decline"} and user.role != "finance":
        raise HTTPException(status_code=403, detail="Only Finance can approve or decline merchant requests.")

    merchant = db.scalar(
        select(Merchant).where(
            Merchant.id == merchant_id, Merchant.organization_id == organization_id(user)
        )
    )
    if merchant is None:
        raise HTTPException(status_code=404, detail="Merchant was not found.")
    if data.action == "verify":
        if not (merchant.receiving_account or "").strip():
            merchant.receiving_account = f"merchant-recv:{merchant.organization_id}:{merchant.merchant_code}"
        merchant.verification_status = "VERIFIED"
        merchant.verified = True
        merchant.verified_at = datetime.now(timezone.utc)
        merchant.mcc_channel_verified = False
    elif data.action == "approve":
        # Finance's approval verifies the merchant for company use in one step.
        if not (merchant.receiving_account or "").strip():
            merchant.receiving_account = f"merchant-recv:{merchant.organization_id}:{merchant.merchant_code}"
        merchant.verification_status = "VERIFIED"
        merchant.verified_at = merchant.verified_at or datetime.now(timezone.utc)
        merchant.mcc_channel_verified = False
        merchant.company_approval = "APPROVED"
        merchant.verified = True
        merchant.is_active = True
    elif data.action == "decline":
        merchant.company_approval = "DECLINED"
        merchant.verified = False
        merchant.is_active = False
    elif data.action == "suspend":
        merchant.company_approval = "SUSPENDED"
        merchant.verified = False
        merchant.is_active = False
    elif data.action == "activate":
        merchant.is_active = True
        if merchant.company_approval == "SUSPENDED":
            if not (merchant.receiving_account or "").strip():
                merchant.receiving_account = f"merchant-recv:{merchant.organization_id}:{merchant.merchant_code}"
            if merchant.verification_status != "VERIFIED":
                merchant.verification_status = "VERIFIED"
                merchant.verified_at = merchant.verified_at or datetime.now(timezone.utc)
            merchant.company_approval = "APPROVED"
            merchant.verified = True
    elif data.action == "deactivate":
        merchant.is_active = False
        merchant.verified = False
    if data.provider_merchant_id is not None:
        # Only store an explicitly supplied MID — never generate one.
        merchant.provider_merchant_id = data.provider_merchant_id.strip() or None
    if data.payment_provider is not None:
        merchant.payment_provider = data.payment_provider.strip() or None
    audit(db, user, f"merchant.{data.action}", "merchant", str(merchant.id), {
        "code": merchant.merchant_code,
        "company_approval": merchant.company_approval,
        "verification_status": merchant.verification_status,
        "provider_merchant_id_set": bool(merchant.provider_merchant_id),
        "mcc_channel_verified": False,
    })
    db.commit()
    return serialize_merchant(merchant)


@app.patch("/api/policies/{policy_id}/merchants")
def assign_policy_merchants(
    policy_id: int,
    data: PolicyMerchantsInput,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("org_admin", "finance")),
):
    """Assign company-approved merchants to an employee travel allocation policy."""
    from app.merchant_registry import merchant_is_payable

    org_id = organization_id(user)
    policy = db.scalar(
        select(Policy).where(Policy.id == policy_id, Policy.organization_id == org_id).with_for_update()
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Policy was not found.")
    if policy.config.get("milestone_required"):
        raise HTTPException(status_code=422, detail="Vendor escrow policies do not use merchant allow-lists.")
    merchants = db.scalars(
        select(Merchant).where(
            Merchant.organization_id == org_id,
            Merchant.merchant_code.in_(data.merchant_ids),
        )
    ).all()
    if len(merchants) != len(set(data.merchant_ids)) or any(not merchant_is_payable(m) for m in merchants):
        raise HTTPException(status_code=422, detail="Only company-approved active merchants can be assigned.")
    mccs = sorted({m.mcc for m in merchants if m.mcc})
    config = dict(policy.config or {})
    config["merchant_ids"] = list(data.merchant_ids)
    config["allowed_mcc"] = mccs
    config["version"] = int(config.get("version", 1)) + 1
    policy.config = config
    audit(db, user, "policy.merchants_assigned", "policy", str(policy.id), {
        "merchant_count": len(data.merchant_ids),
        "merchant_ids": data.merchant_ids,
    })
    db.commit()
    return {"id": policy.id, "merchant_ids": config["merchant_ids"], "allowed_mcc": config["allowed_mcc"]}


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
