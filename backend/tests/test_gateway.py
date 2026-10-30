from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.gateway import run_payment_gateway
from app.models import Merchant, Organization, Policy, Token, User
from app.security import hash_password


def _world(Session):
    db = Session()
    now = datetime.now(timezone.utc)
    org = Organization(name="Gateway Org", status="active", plan="PoC")
    db.add(org)
    db.flush()
    employee = User(
        email="gw-employee@erupeer.local",
        full_name="Gateway Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
        is_active=True,
    )
    db.add(employee)
    db.flush()
    policy = Policy(
        organization_id=org.id,
        name="Travel",
        status="active",
        config={
            "beneficiary_id": employee.id,
            "merchant_ids": ["AIR-01"],
            "allowed_mcc": ["4511"],
            "budget": "30000.00",
            "spent": "0.00",
            "max_transaction": "15000.00",
            "approval_threshold": "10000.00",
            "version": 1,
            "valid_from": (now - timedelta(days=1)).isoformat(),
            "valid_until": (now + timedelta(days=30)).isoformat(),
            "milestone_required": False,
        },
    )
    db.add(policy)
    db.flush()
    token = Token(
        token_uid="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=policy.id,
        initial_amount=Decimal("30000.00"),
        remaining=Decimal("30000.00"),
        status="active",
        valid_until=now + timedelta(days=30),
    )
    db.add_all([
        token,
        Merchant(
            organization_id=org.id, merchant_code="AIR-01", name="Northstar Air", mcc="4511",
            category="airlines", verification_status="VERIFIED", company_approval="APPROVED",
            is_active=True, verified=True, mcc_channel_verified=False, data_source="test",
        ),
        Merchant(
            organization_id=org.id, merchant_code="OTHER-01", name="Retail", mcc="5399",
            category="other", verification_status="VERIFIED", company_approval="APPROVED",
            is_active=True, verified=True, mcc_channel_verified=False, data_source="test",
        ),
    ])
    db.commit()
    db.close()
    return employee.email, token.token_uid


def test_gateway_approves_and_is_idempotent(client):
    http, Session = client
    _world(Session)
    db = Session()
    employee = db.query(User).filter(User.email == "gw-employee@erupeer.local").one()
    token = db.query(Token).filter(Token.token_uid == "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee").one()
    first = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="AIR-01",
        amount=Decimal("1000.00"),
        description="Flight",
        idempotency_key="idem-approve-1",
    )
    db.commit()
    assert first.code == "APPROVED"
    assert first.http_status == 200
    assert first.receipt["ledger_transaction_id"] == first.transaction_id

    second = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="AIR-01",
        amount=Decimal("1000.00"),
        description="Flight",
        idempotency_key="idem-approve-1",
    )
    assert second.code == "APPROVED"
    assert second.transaction_id == first.transaction_id
    db.refresh(token)
    assert token.remaining == Decimal("29000.00")
    db.close()


def test_gateway_rejects_category_and_missing_allocation(client):
    http, Session = client
    _world(Session)
    db = Session()
    employee = db.query(User).filter(User.email == "gw-employee@erupeer.local").one()
    token = db.query(Token).filter(Token.token_uid == "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee").one()
    blocked = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="OTHER-01",
        amount=Decimal("500.00"),
        description="Retail",
        idempotency_key="idem-category",
    )
    assert blocked.code == "CATEGORY_NOT_ALLOWED"
    assert blocked.http_status == 403

    missing = run_payment_gateway(
        db,
        user=employee,
        token_uid="00000000-0000-4000-8000-000000000000",
        merchant_code="AIR-01",
        amount=Decimal("100.00"),
        description="x",
        idempotency_key="idem-missing",
    )
    assert missing.code == "ALLOCATION_NOT_FOUND"
    assert missing.http_status == 404
    db.close()


def test_purpose_denial_cannot_be_escalated(client):
    http, Session = client
    _world(Session)
    from app.security import create_access_token

    db = Session()
    employee = db.query(User).filter(User.email == "gw-employee@erupeer.local").one()
    token = db.query(Token).filter(Token.token_uid == "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee").one()
    blocked = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="OTHER-01",
        amount=Decimal("500.00"),
        description="Personal retail",
        idempotency_key="idem-no-override",
    )
    db.commit()
    assert blocked.code == "CATEGORY_NOT_ALLOWED"
    headers = {"Authorization": f"Bearer {create_access_token(employee)}"}
    escalate = http.post("/api/exceptions", headers=headers, json={
        "transaction_id": blocked.transaction_id,
        "justification": "Please let me spend company money at retail.",
    })
    assert escalate.status_code == 422
    db.close()


def test_gateway_pending_above_threshold(client):
    http, Session = client
    _world(Session)
    db = Session()
    employee = db.query(User).filter(User.email == "gw-employee@erupeer.local").one()
    token = db.query(Token).filter(Token.token_uid == "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee").one()
    pending = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="AIR-01",
        amount=Decimal("12000.00"),
        description="Large booking",
        idempotency_key="idem-pending",
    )
    assert pending.code == "PENDING_APPROVAL"
    assert pending.http_status == 202
    assert pending.pending is True
    db.refresh(token)
    assert token.remaining == Decimal("30000.00")
    db.close()


def test_expired_allocation_returns_unspent_to_company_wallet(client):
    http, Session = client
    _world(Session)
    from app.models import PlatformSetting

    db = Session()
    employee = db.query(User).filter(User.email == "gw-employee@erupeer.local").one()
    token = db.query(Token).filter(Token.token_uid == "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee").one()
    policy = db.query(Policy).filter(Policy.id == token.policy_id).one()
    db.add(PlatformSetting(key="treasury_balance", value={"value": "1000.00"}))
    token.remaining = Decimal("2500.00")
    token.valid_until = datetime.now(timezone.utc) - timedelta(hours=1)
    policy.config = {
        **policy.config,
        "valid_until": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
    }
    db.commit()

    denied = run_payment_gateway(
        db,
        user=employee,
        token_uid=token.token_uid,
        merchant_code="AIR-01",
        amount=Decimal("100.00"),
        description="Too late",
        idempotency_key="idem-expired-return",
    )
    db.commit()
    assert denied.code == "ALLOCATION_EXPIRED"
    assert "company wallet" in denied.message.lower()
    db.refresh(token)
    assert token.status == "expired"
    assert token.remaining == Decimal("0.00")
    treasury = db.get(PlatformSetting, "treasury_balance")
    assert treasury is not None
    assert Decimal(str(treasury.value["value"])) == Decimal("3500.00")
    db.close()
