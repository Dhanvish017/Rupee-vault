from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.ledger import append_transaction, verify_ledger
from app.models import LedgerTransaction, Merchant, Organization, PlatformSetting, Policy, Token, User
from app.security import hash_password


def setup_data(Session):
    db = Session()
    org = Organization(name="API Test Org")
    db.add(org)
    db.flush()
    employee = User(
        email="employee@test.local",
        full_name="Test Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
    )
    second_employee = User(
        email="second.employee@test.local",
        full_name="Second Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
    )
    admin = User(
        email="finance@test.local",
        full_name="Test Finance",
        password_hash=hash_password("testing-password-123"),
        role="finance",
        organization_id=org.id,
    )
    org_admin = User(
        email="orgadmin@test.local",
        full_name="Test Organization Admin",
        password_hash=hash_password("testing-password-123"),
        role="org_admin",
        organization_id=org.id,
    )
    vendor = User(
        email="vendor@test.local",
        full_name="Test Vendor",
        password_hash=hash_password("testing-password-123"),
        role="vendor",
        organization_id=org.id,
    )
    db.add_all([employee, second_employee, admin, org_admin, vendor])
    db.add(PlatformSetting(key="treasury_balance", value={"value": "960000.00"}))
    db.flush()
    merchant = Merchant(
        organization_id=org.id, merchant_code="AIR-TEST", name="Test Air", mcc="4511", verified=True
    )
    other_merchant = Merchant(
        organization_id=org.id, merchant_code="OTHER-TEST", name="Other Test", mcc="5399", verified=True
    )
    policy = Policy(
        organization_id=org.id,
        name="Test Travel",
        config={
            "beneficiary_id": employee.id,
            "merchant_ids": ["AIR-TEST"],
            "allowed_mcc": ["4511"],
            "budget": "30000",
            "budget_remaining": "0",
            "spent": "0",
            "max_transaction": "15000",
            "valid_from": datetime.now(timezone.utc).isoformat(),
            "valid_until": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
            "milestone_required": False,
        },
    )
    escrow_policy = Policy(
        organization_id=org.id,
        name="Test Vendor Escrow",
        config={
            "beneficiary_id": vendor.id,
            "merchant_ids": [],
            "allowed_mcc": [],
            "budget": "10000",
            "budget_remaining": "0",
            "spent": "0",
            "max_transaction": "10000",
            "valid_from": datetime.now(timezone.utc).isoformat(),
            "valid_until": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
            "milestone_required": True,
        },
    )
    db.add_all([merchant, other_merchant, policy, escrow_policy])
    db.flush()
    token = Token(
        token_uid="99999999-8888-4777-8777-666666666666",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=policy.id,
        initial_amount=Decimal("30000"),
        remaining=Decimal("30000"),
        valid_until=datetime.now(timezone.utc) + timedelta(days=5),
    )
    escrow = Token(
        token_uid="88888888-7777-4666-8666-555555555555",
        organization_id=org.id,
        owner_id=vendor.id,
        policy_id=escrow_policy.id,
        initial_amount=Decimal("10000"),
        remaining=Decimal("10000"),
        valid_until=datetime.now(timezone.utc) + timedelta(days=5),
    )
    db.add_all([token, escrow])
    db.flush()
    append_transaction(db, org.id, "issuance", Decimal("30000"), "treasury", f"token:{token.token_uid}",
                       "settled", admin.id, token)
    append_transaction(db, org.id, "issuance", Decimal("10000"), "treasury", f"token:{escrow.token_uid}",
                       "settled", admin.id, escrow)
    db.commit()
    db.close()


def login(client, email):
    response = client.post("/api/auth/login", data={"username": email, "password": "testing-password-123"})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_payment_success_rejection_and_ledger_verification(client):
    http, Session = client
    setup_data(Session)
    headers = login(http, "employee@test.local")
    body = {
        "token_uid": "99999999-8888-4777-8777-666666666666",
        "merchant_code": "AIR-TEST",
        "amount": "1200.00",
    }
    missing_token = http.post(
        "/api/payments",
        json={**body, "token_uid": "00000000-0000-4000-8000-000000000000"},
        headers=headers,
    )
    assert missing_token.status_code == 200
    assert missing_token.json()["approved"] is False
    assert missing_token.json()["transaction"]["reason"]
    accepted = http.post("/api/payments", json=body, headers=headers)
    assert accepted.status_code == 200
    assert accepted.json()["approved"] is True
    body["merchant_code"] = "OTHER-TEST"
    rejected = http.post("/api/payments", json=body, headers=headers)
    assert rejected.status_code == 200
    assert rejected.json()["approved"] is False
    assert rejected.json()["transaction"]["reason"]
    request = http.post("/api/exceptions", json={
        "transaction_id": rejected.json()["transaction"]["id"],
        "justification": "This out-of-policy category is required for urgent business travel.",
    }, headers=headers)
    assert request.status_code == 200
    finance_headers = login(http, "finance@test.local")
    employee_records = http.get("/api/employees", headers=finance_headers)
    assert employee_records.status_code == 200
    assert all("password_hash" not in person for person in employee_records.json())
    decision = http.post(
        f"/api/exceptions/{request.json()['id']}/decision",
        json={"approved": True, "reason": "Verified and approved by Finance."},
        headers=finance_headers,
    )
    assert decision.status_code == 200, decision.text
    assert decision.json()["settlement"]["kind"] == "payment_exception_settlement"
    assert http.get("/api/ledger/verify", headers=headers).json()["valid"] is True


def test_ledger_verification_detects_altered_record(client):
    _, Session = client
    setup_data(Session)
    db = Session()
    tx = db.query(LedgerTransaction).first()
    tx.amount = Decimal("2")
    db.commit()
    assert verify_ledger(db, tx.organization_id)["valid"] is False
    tx.amount = Decimal("30000")
    db.commit()
    assert verify_ledger(db, tx.organization_id)["valid"] is True
    tx.created_at += timedelta(days=1)
    db.commit()
    assert verify_ledger(db, tx.organization_id)["valid"] is False
    tx.created_at = datetime.fromisoformat(tx.payload["created_at"])
    db.commit()
    assert verify_ledger(db, tx.organization_id)["valid"] is True
    token = db.query(Token).first()
    token.remaining = Decimal("1")
    db.commit()
    assert verify_ledger(db, tx.organization_id)["valid"] is False
    db.close()


def test_escrow_invoice_reservation_release_and_refund(client):
    http, Session = client
    setup_data(Session)
    vendor_headers = login(http, "vendor@test.local")
    assert len(http.get("/api/tokens", headers=vendor_headers).json()) == 1
    invoice = http.post("/api/invoices", json={
        "token_uid": "88888888-7777-4666-8666-555555555555",
        "invoice_number": "INV-100",
        "amount": "8000.00",
        "milestone": "Delivery acceptance",
        "evidence": "Local demo delivery evidence.",
    }, headers=vendor_headers)
    assert invoice.status_code == 200
    oversubscribed = http.post("/api/invoices", json={
        "token_uid": "88888888-7777-4666-8666-555555555555",
        "invoice_number": "INV-101",
        "amount": "3000.00",
        "milestone": "Additional milestone",
        "evidence": "Would exceed reserved escrow.",
    }, headers=vendor_headers)
    assert oversubscribed.status_code == 422
    finance_headers = login(http, "finance@test.local")
    approved = http.post(f"/api/invoices/{invoice.json()['id']}/milestone-approval", headers=finance_headers)
    assert approved.status_code == 200
    released = http.post(f"/api/invoices/{invoice.json()['id']}/release", headers=finance_headers)
    assert released.status_code == 200
    refund = http.post(f"/api/invoices/{invoice.json()['id']}/refund", headers=finance_headers)
    assert refund.status_code == 200
    assert refund.json()["invoice"]["status"] == "refunded"
    assert http.get("/api/ledger/verify", headers=finance_headers).json()["valid"] is True


def test_expiry_processing_is_idempotent(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    org = db.query(Organization).first()
    employee = db.query(User).filter_by(role="employee").first()
    policy = db.query(Policy).filter_by(name="Test Travel").first()
    expired_token = Token(
        token_uid="77777777-6666-4555-8555-444444444444",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=policy.id,
        initial_amount=Decimal("500"),
        remaining=Decimal("500"),
        valid_until=datetime.now(timezone.utc) - timedelta(days=1),
    )
    db.add(expired_token)
    db.flush()
    append_transaction(db, org.id, "issuance", Decimal("500"), "treasury", f"token:{expired_token.token_uid}",
                       "settled", employee.id, expired_token)
    db.commit()
    db.close()
    finance_headers = login(http, "finance@test.local")
    first = http.post("/api/expiry/process", headers=finance_headers)
    second = http.post("/api/expiry/process", headers=finance_headers)
    assert first.status_code == second.status_code == 200
    assert first.json()["returned_to_treasury"] == "500.00"
    assert second.json()["returned_to_treasury"] == "0"
    assert second.json()["processed"] == 0
    assert http.get("/api/ledger/verify", headers=finance_headers).json()["valid"] is True


def test_token_transfer_preserves_balance_and_scopes_owner(client):
    http, Session = client
    setup_data(Session)
    finance_headers = login(http, "finance@test.local")
    transferred = http.post(
        "/api/tokens/99999999-8888-4777-8777-666666666666/transfer",
        json={"new_owner_id": 2},
        headers=finance_headers,
    )
    assert transferred.status_code == 200, transferred.text
    assert transferred.json()["remaining"] == "30000.00"
    original_owner = login(http, "employee@test.local")
    new_owner = login(http, "second.employee@test.local")
    assert http.get("/api/tokens", headers=original_owner).json() == []
    new_owner_tokens = http.get("/api/tokens", headers=new_owner).json()
    assert len(new_owner_tokens) == 1
    assert new_owner_tokens[0]["remaining"] == "30000.00"
    assert http.get("/api/ledger/verify", headers=finance_headers).json()["valid"] is True


def test_allocation_obeys_policy_budget_and_treasury_balance(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    setting = db.get(PlatformSetting, "treasury_balance")
    setting.value = {"value": "3000.00"}
    org = db.query(Organization).first()
    employee = db.query(User).filter_by(email="second.employee@test.local").first()
    now = datetime.now(timezone.utc)
    policy = Policy(
        organization_id=org.id,
        name="Allocation test",
        config={
            "beneficiary_id": employee.id,
            "merchant_ids": ["AIR-TEST"],
            "allowed_mcc": ["4511"],
            "budget": "5000.00",
            "budget_remaining": "5000.00",
            "spent": "0.00",
            "max_transaction": "5000.00",
            "valid_from": (now - timedelta(minutes=1)).isoformat(),
            "valid_until": (now + timedelta(days=5)).isoformat(),
            "milestone_required": False,
        },
    )
    db.add(policy)
    db.commit()
    db.close()
    headers = login(http, "orgadmin@test.local")
    body = {
        "owner_id": employee.id,
        "policy_id": policy.id,
        "amount": "4000.00",
        "valid_until": (now + timedelta(days=2)).isoformat(),
    }
    insufficient = http.post("/api/tokens/allocate", json=body, headers=headers)
    assert insufficient.status_code == 409
    body["amount"] = "2500.00"
    allocated = http.post("/api/tokens/allocate", json=body, headers=headers)
    assert allocated.status_code == 200
    db = Session()
    assert db.get(PlatformSetting, "treasury_balance").value["value"] == "500.00"
    db.close()


def test_reconciliation_exports_are_role_protected(client):
    http, Session = client
    setup_data(Session)
    finance_headers = login(http, "finance@test.local")
    csv_export = http.get("/api/reconciliation.csv", headers=finance_headers)
    pdf_export = http.get("/api/reconciliation.pdf", headers=finance_headers)
    assert csv_export.status_code == pdf_export.status_code == 200
    assert "text/csv" in csv_export.headers["content-type"]
    assert pdf_export.content.startswith(b"%PDF")
    employee_headers = login(http, "employee@test.local")
    assert http.get("/api/reconciliation.csv", headers=employee_headers).status_code == 403
