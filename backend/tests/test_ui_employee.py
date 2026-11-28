"""Employee React-UI adapter: read-first endpoints, ownership and QR guards."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

from sqlalchemy import func, select

from app.main import app
from app.models import (
    AuditEvent,
    LedgerTransaction,
    Merchant,
    NewUiRecord,
    Organization,
    Policy,
    Token,
    User,
)
from app.security import create_access_token, hash_password
from app.ui_employee import QR_PAY_BLOCKED_DETAIL, router as employee_router
from app.ui_common import to_paise

# The parent session integrates the router in app/main.py. Include it here too
# only when it has not been integrated yet, so this file is runnable standalone.
if not any(getattr(route, "path", "").startswith("/api/employee/") for route in app.routes):
    app.include_router(employee_router)

PASSWORD = "testing-password-123"


def _setup(Session):
    db = Session()
    now = datetime.now(timezone.utc)
    org = Organization(name="Employee Adapter Org", status="active", plan="PoC")
    other_org = Organization(name="Employee Adapter Other Org", status="active", plan="PoC")
    db.add_all([org, other_org])
    db.flush()

    employee = User(
        email="ui-emp@test.local", full_name="Employee One",
        password_hash=hash_password(PASSWORD), role="employee",
        organization_id=org.id, is_active=True,
    )
    coworker = User(
        email="ui-emp-two@test.local", full_name="Employee Two",
        password_hash=hash_password(PASSWORD), role="employee",
        organization_id=org.id, is_active=True,
    )
    admin = User(
        email="ui-admin@test.local", full_name="Org Admin",
        password_hash=hash_password(PASSWORD), role="org_admin",
        organization_id=org.id, is_active=True,
    )
    outsider = User(
        email="ui-outsider@test.local", full_name="Outsider",
        password_hash=hash_password(PASSWORD), role="employee",
        organization_id=other_org.id, is_active=True,
    )
    db.add_all([employee, coworker, admin, outsider])
    db.flush()

    config = {
        "beneficiary_id": employee.id,
        "merchant_ids": ["AIR-01"],
        "allowed_mcc": ["4511"],
        "allowed_merchants": [
            {"merchant_name": "Northstar Air", "merchant_code": "AIR-01", "category": "airlines"}
        ],
        "budget": "30000.00",
        "budget_remaining": "28000.00",
        "spent": "2000.00",
        "max_transaction": "15000.00",
        "daily_spending_limit": "5000.00",
        "approval_threshold": "25000.00",
        "valid_from": (now - timedelta(days=5)).isoformat(),
        "valid_until": (now + timedelta(days=20)).isoformat(),
        "milestone_required": False,
        "version": 1,
    }
    policy = Policy(organization_id=org.id, name="Travel Policy", status="active", config=config)
    coworker_policy = Policy(
        organization_id=org.id,
        name="Coworker Policy",
        status="active",
        config={**config, "beneficiary_id": coworker.id},
    )
    db.add_all([policy, coworker_policy])
    db.flush()

    token = Token(
        token_uid="ui-token-one", organization_id=org.id, owner_id=employee.id,
        policy_id=policy.id, initial_amount=Decimal("30000.00"),
        remaining=Decimal("28000.00"), status="active",
        valid_until=now + timedelta(days=20),
    )
    expired_token = Token(
        token_uid="ui-token-expired", organization_id=org.id, owner_id=employee.id,
        policy_id=policy.id, initial_amount=Decimal("1000.00"),
        remaining=Decimal("1000.00"), status="expired",
        valid_until=now - timedelta(hours=1),
    )
    coworker_token = Token(
        token_uid="ui-token-two", organization_id=org.id, owner_id=coworker.id,
        policy_id=coworker_policy.id, initial_amount=Decimal("9000.00"),
        remaining=Decimal("9000.00"), status="active",
        valid_until=now + timedelta(days=10),
    )
    db.add_all([token, expired_token, coworker_token])
    db.flush()

    db.add_all(
        [
            Merchant(
                organization_id=org.id, merchant_code="AIR-01", name="Northstar Air",
                mcc="4511", category="airlines", verification_status="VERIFIED",
                company_approval="APPROVED", is_active=True, verified=True,
                mcc_channel_verified=False, receiving_account="merchant-recv:AIR-01",
                data_source="test",
            ),
            Merchant(
                organization_id=org.id, merchant_code="OTHER-01", name="Retail Store",
                mcc="5399", category="other", verification_status="VERIFIED",
                company_approval="APPROVED", is_active=True, verified=True,
                mcc_channel_verified=False, receiving_account="merchant-recv:OTHER-01",
                data_source="test",
            ),
        ]
    )
    db.flush()

    def add_tx(kind, amount, status, actor, owner_token, from_account, to_account, reason=None):
        payload = {
            "organization_id": org.id,
            "token_uid": owner_token.token_uid,
            "token_owner_id": actor.id,
            "token_policy_id": owner_token.policy_id,
            "kind": kind,
            "amount": format(Decimal(str(amount)), ".2f"),
            "from_account": from_account,
            "to_account": to_account,
            "status": status,
            "reason": reason,
            "actor_id": actor.id,
        }
        tx = LedgerTransaction(
            organization_id=org.id,
            token_id=owner_token.id,
            actor_id=actor.id,
            kind=kind,
            amount=Decimal(str(amount)),
            from_account=from_account,
            to_account=to_account,
            status=status,
            reason=reason,
            payload=payload,
            payload_signature="test-signature",
            previous_hash="0" * 64,
            record_hash=f"test-hash-{uuid4().hex}",
            created_at=now,
        )
        db.add(tx)
        db.flush()
        return tx.id

    own_payment = add_tx(
        "payment", "2000.00", "settled", employee, token,
        f"token:{token.token_uid}", "merchant:AIR-01",
    )
    own_rejection = add_tx(
        "payment_attempt", "500.00", "rejected", employee, token,
        f"employee:{employee.id}", "merchant:OTHER-01",
        "Merchant category is not authorized.",
    )
    own_issuance = add_tx(
        "issuance", "30000.00", "settled", admin, token,
        "treasury", f"token:{token.token_uid}",
    )
    coworker_payment = add_tx(
        "payment", "700.00", "settled", coworker, coworker_token,
        f"token:{coworker_token.token_uid}", "merchant:AIR-01",
    )
    db.commit()

    ids = {
        "org": org.id,
        "other_org": other_org.id,
        "employee": employee.id,
        "coworker": coworker.id,
        "admin": admin.id,
        "outsider": outsider.id,
        "policy": policy.id,
        "token": token.id,
        "expired_token": expired_token.id,
        "coworker_token": coworker_token.id,
        "own_payment": own_payment,
        "own_rejection": own_rejection,
        "own_issuance": own_issuance,
        "coworker_payment": coworker_payment,
        "allocated_paise": to_paise(token.initial_amount) + to_paise(expired_token.initial_amount),
        "available_paise": to_paise(token.remaining) + to_paise(expired_token.remaining),
    }
    db.close()
    return ids


def _headers(Session, user_id: int) -> dict:
    db = Session()
    try:
        user = db.get(User, user_id)
        return {"Authorization": f"Bearer {create_access_token(user)}"}
    finally:
        db.close()


def _counts(Session) -> dict:
    db = Session()
    try:
        return {
            "ledger": db.scalar(select(func.count()).select_from(LedgerTransaction)) or 0,
            "audit": db.scalar(select(func.count()).select_from(AuditEvent)) or 0,
            "records": db.scalar(select(func.count()).select_from(NewUiRecord)) or 0,
        }
    finally:
        db.close()


def test_employee_routes_require_auth_and_employee_role(client):
    api, Session = client
    ids = _setup(Session)
    unauthenticated = api.get("/api/employee/overview")
    assert unauthenticated.status_code == 401
    assert api.get("/api/employee/wallet").status_code == 401
    assert api.post("/api/employee/qr/validate", json={"qr_payload": "AIR-01"}).status_code == 401

    admin_headers = _headers(Session, ids["admin"])
    for path in (
        "/api/employee/overview", "/api/employee/policies",
        "/api/employee/wallet", "/api/employee/transactions",
        "/api/employee/notifications", "/api/employee/profile",
    ):
        assert api.get(path, headers=admin_headers).status_code == 403
    # A valid employee of another organisation is scoped to that organisation,
    # never to this one's data.
    outsider_headers = _headers(Session, ids["outsider"])
    assert api.get("/api/employee/transactions", headers=outsider_headers).json() == {"transactions": []}
    assert api.get("/api/employee/policies", headers=outsider_headers).json() == {"policies": []}


def test_overview_wallet_policies_shapes_and_employee_isolation(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])

    overview = api.get("/api/employee/overview", headers=headers)
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert set(body) == {
        "metrics", "walletSummary", "activePolicies", "recentTransactions",
        "recentScans", "notifications",
    }
    assert body["metrics"]["total_allocated_paise"] == ids["allocated_paise"]
    assert body["metrics"]["available_balance_paise"] == ids["available_paise"]
    assert body["metrics"]["total_spent_paise"] == ids["allocated_paise"] - ids["available_paise"]
    assert body["metrics"]["reserved_paise"] == 0
    assert body["metrics"]["active_policies_count"] >= 1
    assert body["metrics"]["transactions_count"] >= 3
    assert body["walletSummary"]["upcoming_expiry"]
    assert body["notifications"] and all(set(n) >= {"id", "title", "message", "type", "read", "created_at"} for n in body["notifications"])
    assert all(isinstance(n["read"], int) for n in body["notifications"])
    visible_tx_ids = {tx["id"] for tx in body["recentTransactions"]}
    assert str(ids["own_payment"]) in visible_tx_ids
    assert str(ids["coworker_payment"]) not in visible_tx_ids
    assert all(tx["status"] in {"SUCCESS", "FAILED", "REVERSED", "REFUNDED"} for tx in body["recentTransactions"])
    assert all(isinstance(tx["amount_paise"], int) for tx in body["recentTransactions"])
    assert body["recentScans"] and all("scan_status" in scan for scan in body["recentScans"])

    wallet = api.get("/api/employee/wallet", headers=headers)
    assert wallet.status_code == 200, wallet.text
    wallet_body = wallet.json()
    assert set(wallet_body) == {"balance", "policies", "ledger"}
    assert wallet_body["balance"]["total_allocated_paise"] == ids["allocated_paise"]
    assert all(set(p) >= {"id", "policy_name", "allocated_paise", "used_paise", "remaining_paise"} for p in wallet_body["policies"])
    assert all(isinstance(entry["amount_paise"], int) for entry in wallet_body["ledger"])
    assert all(entry["direction"] in {"DEBIT", "CREDIT"} for entry in wallet_body["ledger"])
    assert {entry["id"] for entry in wallet_body["ledger"]}.isdisjoint({str(ids["coworker_payment"])})

    policies = api.get("/api/employee/policies", headers=headers).json()["policies"]
    assert policies
    assert str(ids["token"]) in {item["id"] for item in policies}
    assert str(ids["coworker_token"]) not in {item["id"] for item in policies}
    policy = next(item for item in policies if item["id"] == str(ids["token"]))
    assert policy["allocated_amount_paise"] == to_paise("30000.00")
    assert policy["used_amount_paise"] == to_paise("2000.00")
    assert policy["per_tx_limit_paise"] == to_paise("15000.00")
    assert policy["daily_spending_limit_paise"] == to_paise("5000.00")
    assert any(m["merchant_code"] == "AIR-01" for m in policy["allowed_merchants"])

    detail = api.get(f"/api/employee/policies/{policy['id']}", headers=headers)
    assert detail.status_code == 200, detail.text
    detail_body = detail.json()
    assert set(detail_body) == {"policy", "merchants", "timeline", "transactions"}
    assert detail_body["policy"]["id"] == policy["id"]
    assert all(isinstance(item, dict) for item in detail_body["timeline"])
    assert {item["id"] for item in detail_body["transactions"]} <= {
        tx["id"] for tx in wallet_body["ledger"]
    }
    assert api.get(f"/api/employee/policies/{ids['coworker_token']}", headers=headers).status_code == 404


def test_transactions_receipt_and_spending_analysis_only_include_own_data(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])

    response = api.get("/api/employee/transactions", headers=headers)
    assert response.status_code == 200, response.text
    transactions = response.json()["transactions"]
    tx_ids = {item["id"] for item in transactions}
    assert str(ids["own_payment"]) in tx_ids
    assert str(ids["own_rejection"]) in tx_ids
    assert str(ids["coworker_payment"]) not in tx_ids
    own = next(item for item in transactions if item["id"] == str(ids["own_payment"]))
    assert own["amount_paise"] == to_paise("2000.00")
    assert own["employee_id"] == str(ids["employee"])
    assert own["policy_id"] == str(ids["policy"])
    assert own["policy_name"] == "Travel Policy"
    assert own["merchant_code"] == "AIR-01"
    assert own["category"] == "airlines"
    assert own["status"] == "SUCCESS"
    rejected = next(item for item in transactions if item["id"] == str(ids["own_rejection"]))
    assert rejected["status"] == "FAILED"
    assert "category" in rejected["rejection_reason"].lower()

    receipt = api.get(f"/api/employee/transactions/{ids['own_payment']}/receipt", headers=headers)
    assert receipt.status_code == 200, receipt.text
    assert receipt.json()["receipt"]["amount_paise"] == to_paise("2000.00")
    assert api.get(f"/api/employee/transactions/{ids['coworker_payment']}/receipt", headers=headers).status_code == 404

    analysis_response = api.get("/api/employee/spending-analysis", headers=headers)
    assert analysis_response.status_code == 200, analysis_response.text
    analysis = analysis_response.json()
    assert set(analysis) == {
        "categoryBreakdown", "policyBreakdown", "topMerchants",
        "monthlyTrends", "totalSpentPaise",
    }
    assert analysis["totalSpentPaise"] == to_paise("2000.00")
    assert any(item["category"] == "airlines" and item["total_paise"] == to_paise("2000.00") for item in analysis["categoryBreakdown"])
    assert any(item["policy_id"] == str(ids["policy"]) for item in analysis["policyBreakdown"])
    assert analysis["topMerchants"]
    assert any(item["merchant_name"] == "Northstar Air" for item in analysis["topMerchants"])
    assert all(item["month"] for item in analysis["monthlyTrends"])


def test_qr_validation_is_read_only_and_payment_is_blocked(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])
    from app.merchant_codes import qr_payload as build_qr

    before = _counts(Session)
    validation = api.post(
        "/api/employee/qr/validate",
        headers=headers,
        json={"qr_payload": build_qr("AIR-01"), "amount_paise": to_paise("1000.00")},
    )
    assert validation.status_code == 200, validation.text
    result = validation.json()
    assert result["authorized"] is True
    assert result["status"] == "AUTHORIZED"
    assert result["merchant"]["merchant_code"] == "AIR-01"
    assert result["policy"]["id"] == str(ids["token"])
    assert result["amount_paise"] == to_paise("1000.00")
    assert result["available_balance_paise"] == to_paise("28000.00")
    assert result["limits"]["per_tx_limit_paise"] == to_paise("15000.00")
    assert result["scan_id"]

    unauthorized = api.post(
        "/api/employee/qr/validate",
        headers=headers,
        json={"qr_payload": "OTHER-01", "amount_paise": to_paise("500.00")},
    ).json()
    assert unauthorized["authorized"] is False
    assert unauthorized["status"] == "UNAUTHORIZED_MERCHANT"
    assert "approved list" in unauthorized["reason"].lower()

    invalid = api.post(
        "/api/employee/qr/validate",
        headers=headers,
        json={"qr_payload": "erupee://pay?merchant=AIR-01&sig=bad", "amount_paise": 100},
    ).json()
    assert invalid["status"] == "INVALID_QR"
    assert invalid["authorized"] is False
    assert _counts(Session) == before

    db = Session()
    try:
        assert db.get(Token, ids["token"]).remaining == Decimal("28000.00")
    finally:
        db.close()

    pay = api.post(
        "/api/employee/qr/pay",
        headers=headers,
        json={
            "policy_id": str(ids["token"]),
            "merchant_code": "AIR-01",
            "amount_paise": to_paise("1000.00"),
            "scan_id": result["scan_id"],
        },
    )
    assert pay.status_code == 501
    assert pay.json()["detail"] == QR_PAY_BLOCKED_DETAIL
    assert api.post(
        "/api/employee/qr/pay",
        headers=headers,
        json={"policy_id": str(ids["token"]), "merchant_code": "AIR-01", "amount_paise": "many"},
    ).status_code == 422
    after = _counts(Session)
    assert after["ledger"] == before["ledger"]
    assert after["records"] == before["records"]
    assert after["audit"] == before["audit"] + 1
    db = Session()
    try:
        blocked = db.scalar(
            select(AuditEvent).where(AuditEvent.action == "employee.qr_pay.blocked_adapter")
        )
        assert blocked is not None
        assert blocked.details["status"] == "blocked_adapter"
        assert db.get(Token, ids["token"]).remaining == Decimal("28000.00")
        assert db.get(Token, ids["token"]).status == "active"
    finally:
        db.close()


def test_notification_read_state_persists_and_stays_owner_scoped(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])
    coworker_headers = _headers(Session, ids["coworker"])

    listed = api.get("/api/employee/notifications", headers=headers)
    assert listed.status_code == 200, listed.text
    notifications = listed.json()["notifications"]
    assert 1 <= len(notifications) <= 2
    notification_id = notifications[0]["id"]
    assert notifications[0]["read"] == 0

    marked = api.patch(f"/api/employee/notifications/{notification_id}/read", headers=headers)
    assert marked.status_code == 200, marked.text
    assert marked.json()["success"] is True
    again = api.get("/api/employee/notifications", headers=headers).json()["notifications"]
    assert next(item for item in again if item["id"] == notification_id)["read"] == 1

    assert api.patch(f"/api/employee/notifications/{notification_id}/read", headers=coworker_headers).status_code == 404
    assert api.patch("/api/employee/notifications/missing/read", headers=headers).status_code == 404

    assert api.post("/api/employee/notifications/read-all", headers=headers).json()["success"] is True
    final = api.get("/api/employee/notifications", headers=headers).json()["notifications"]
    assert all(item["read"] == 1 for item in final)
    assert api.get("/api/employee/notifications", headers=coworker_headers).json()["notifications"]

    db = Session()
    try:
        record = db.scalar(
            select(NewUiRecord).where(
                NewUiRecord.organization_id == ids["org"],
                NewUiRecord.collection == "notifications",
                NewUiRecord.record_id == notification_id,
            )
        )
        assert record is not None
        assert record.data["owner_id"] == str(ids["employee"])
        assert record.data["read"] == 1
        assert any(event.action.startswith("employee.notification") for event in db.scalars(select(AuditEvent)).all())
    finally:
        db.close()


def test_profile_update_persists_and_cannot_change_identity_fields(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])

    profile_response = api.get("/api/employee/profile", headers=headers)
    assert profile_response.status_code == 200, profile_response.text
    profile = profile_response.json()["profile"]
    assert profile["id"] == str(ids["employee"])
    assert profile["employee_id"] == str(ids["employee"])
    assert profile["name"] == "Employee One"
    assert profile["email"] == "ui-emp@test.local"
    assert profile["company_name"] == "Employee Adapter Org"
    assert profile["corporate_allowance_paise"] == ids["allocated_paise"]
    assert profile["corporate_spent_paise"] == ids["allocated_paise"] - ids["available_paise"]

    updated = api.put(
        "/api/employee/profile",
        headers=headers,
        json={"phone": "+91-9000000000", "address": "12 Corporate Street"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["success"] is True
    assert updated.json()["profile"]["phone"] == "+91-9000000000"
    assert api.get("/api/employee/profile", headers=headers).json()["profile"]["address"] == "12 Corporate Street"

    forbidden = api.put(
        "/api/employee/profile",
        headers=headers,
        json={
            "role": "org_admin",
            "organization_id": ids["other_org"],
            "email": "hacked@test.local",
            "full_name": "Hacked",
        },
    )
    assert forbidden.status_code == 422

    db = Session()
    try:
        user = db.get(User, ids["employee"])
        assert user.role == "employee"
        assert user.organization_id == ids["org"]
        assert user.email == "ui-emp@test.local"
        assert user.full_name == "Employee One"
        record = db.get(
            NewUiRecord,
            db.scalar(
                select(NewUiRecord.id).where(
                    NewUiRecord.organization_id == ids["org"],
                    NewUiRecord.collection == "employee_profiles",
                    NewUiRecord.record_id == str(ids["employee"]),
                )
            ),
        )
        assert record is not None
        assert record.data["owner_id"] == str(ids["employee"])
        assert "role" not in record.data
        assert "organization_id" not in record.data
    finally:
        db.close()


def test_evaluate_expirations_reports_without_reclaiming_funds(client):
    api, Session = client
    ids = _setup(Session)
    headers = _headers(Session, ids["employee"])
    before = _counts(Session)

    response = api.post("/api/employee/policies/evaluate-expirations", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    assert any(item["token_uid"] == "ui-token-expired" for item in body["expiredPolicies"])
    assert all(item["returned_paise"] == 0 for item in body["expiredPolicies"])
    assert all(isinstance(item["remaining_paise"], int) for item in body["expiredPolicies"])

    assert _counts(Session) == before
    db = Session()
    try:
        token = db.get(Token, ids["expired_token"])
        assert token.status == "expired"
        assert token.remaining == Decimal("1000.00")
        active = db.get(Token, ids["token"])
        assert active.status == "active"
        assert active.remaining == Decimal("28000.00")
    finally:
        db.close()

    coworker_headers = _headers(Session, ids["coworker"])
    coworker_body = api.post(
        "/api/employee/policies/evaluate-expirations", headers=coworker_headers
    ).json()
    assert all(item["token_uid"] != "ui-token-expired" for item in coworker_body["expiredPolicies"])
