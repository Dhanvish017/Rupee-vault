from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.merchant_codes import DEMO_TRAVEL_CODES, OVERALL_MERCHANTS
from app.merchant_registry import merchant_is_payable
from app.models import Merchant, Organization, PlatformSetting, Policy, Token, User
from app.security import create_access_token, hash_password
from app.seed import seed_merchant_registry


def _org(Session):
    db = Session()
    org = Organization(name="Merchant Registry Org")
    db.add(org)
    db.flush()
    db.add(PlatformSetting(key="treasury_balance", value={"value": "100000.00"}))
    admin = User(
        email="reg-admin@test.local",
        full_name="Registry Admin",
        password_hash=hash_password("testing-password-123"),
        role="org_admin",
        organization_id=org.id,
    )
    employee = User(
        email="reg-employee@test.local",
        full_name="Registry Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
    )
    db.add_all([admin, employee])
    db.flush()
    seed_merchant_registry(db, org.id)
    travel = Policy(
        organization_id=org.id,
        name="Travel",
        status="active",
        config={
            "beneficiary_id": employee.id,
            "merchant_ids": list(DEMO_TRAVEL_CODES),
            "allowed_mcc": ["4511", "7011", "4121"],
            "budget": "30000.00",
            "budget_remaining": "0.00",
            "spent": "0.00",
            "max_transaction": "10000.00",
            "approval_threshold": "25000.00",
            "version": 1,
            "valid_from": datetime.now(timezone.utc).isoformat(),
            "valid_until": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
            "milestone_required": False,
        },
    )
    db.add(travel)
    db.flush()
    token = Token(
        token_uid="bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=travel.id,
        initial_amount=Decimal("10000.00"),
        remaining=Decimal("10000.00"),
        status="active",
        valid_until=datetime.now(timezone.utc) + timedelta(days=30),
    )
    db.add(token)
    db.commit()
    ids = {"org": org.id, "admin": admin.id, "employee": employee.id, "policy": travel.id, "token": token.token_uid}
    db.close()
    return ids


def test_registry_seed_and_payment_rules(client):
    http, Session = client
    ids = _org(Session)
    db = Session()
    admin = db.get(User, ids["admin"])
    employee = db.get(User, ids["employee"])
    admin_headers = {"Authorization": f"Bearer {create_access_token(admin)}"}
    employee_headers = {"Authorization": f"Bearer {create_access_token(employee)}"}

    merchants = db.scalars(select(Merchant).where(Merchant.organization_id == ids["org"])).all()
    assert len(merchants) == len(OVERALL_MERCHANTS)
    for merchant in merchants:
        assert merchant.provider_merchant_id is None
        assert merchant.mcc_channel_verified is False
        if merchant.merchant_code in DEMO_TRAVEL_CODES:
            assert merchant_is_payable(merchant)
        elif merchant.merchant_code == "OTHER-01":
            assert not merchant_is_payable(merchant)
            assert merchant.verification_status == "PENDING_VERIFICATION"
    db.close()

    # Pending merchant cannot be paid even if scanned somehow.
    pending = http.post(
        "/api/payments",
        headers=employee_headers,
        json={
            "token_uid": ids["token"],
            "merchant_code": "HTL-DEN-BLR",
            "amount": "100.00",
            "description": "Pending hotel",
            "idempotency_key": "reg-pending-1",
        },
    )
    assert pending.status_code == 403
    assert pending.json()["code"] == "MERCHANT_UNKNOWN"

    # Approve a pending hotel, assign to policy, then pay succeeds.
    listed = http.get("/api/merchants?category=hotels", headers=admin_headers)
    assert listed.status_code == 200
    den = next(row for row in listed.json() if row["code"] == "HTL-DEN-BLR")
    assert den["provider_merchant_id"] is None
    assert den["mcc_channel_verified"] is False

    assert http.patch(f"/api/merchants/{den['id']}/status", headers=admin_headers, json={"action": "verify"}).status_code == 200
    approved = http.patch(f"/api/merchants/{den['id']}/status", headers=admin_headers, json={"action": "approve"})
    assert approved.status_code == 200
    assert approved.json()["payable"] is True
    assert approved.json()["provider_merchant_id"] is None

    assigned = http.patch(
        f"/api/policies/{ids['policy']}/merchants",
        headers=admin_headers,
        json={"merchant_ids": list(DEMO_TRAVEL_CODES) + ["HTL-DEN-BLR"]},
    )
    assert assigned.status_code == 200, assigned.text

    paid = http.post(
        "/api/payments",
        headers=employee_headers,
        json={
            "token_uid": ids["token"],
            "merchant_code": "HTL-DEN-BLR",
            "amount": "250.00",
            "description": "Hotel stay",
            "idempotency_key": "reg-pay-den-1",
        },
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["code"] == "APPROVED"

    # Suspend blocks further spend.
    assert http.patch(f"/api/merchants/{den['id']}/status", headers=admin_headers, json={"action": "suspend"}).status_code == 200
    blocked = http.post(
        "/api/payments",
        headers=employee_headers,
        json={
            "token_uid": ids["token"],
            "merchant_code": "HTL-DEN-BLR",
            "amount": "50.00",
            "description": "After suspend",
            "idempotency_key": "reg-pay-den-2",
        },
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "MERCHANT_UNKNOWN"

    # Lodge can be added by admin and stays pending without a MID.
    lodge = http.post(
        "/api/merchants",
        headers=admin_headers,
        json={
            "merchant_code": "LDG-DEMO-01",
            "name": "Demo Guest House Bengaluru",
            "category": "lodges",
            "mcc": "7011",
            "city": "Bengaluru",
            "address": "Indiranagar",
        },
    )
    assert lodge.status_code == 200, lodge.text
    assert lodge.json()["verification_status"] == "PENDING_VERIFICATION"
    assert lodge.json()["provider_merchant_id"] is None
    assert lodge.json()["payable"] is False

    workspace = http.get("/api/workspace", headers=employee_headers)
    assert workspace.status_code == 200
    payable_codes = {row["code"] for row in workspace.json()["merchants"]}
    assert "HTL-DEN-BLR" not in payable_codes  # suspended
    assert "AIR-INDIA" in payable_codes or "AIR-INDIGO" in payable_codes
