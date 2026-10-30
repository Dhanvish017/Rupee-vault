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
        organization_id=org.id, merchant_code="AIR-TEST", name="Test Air", mcc="4511",
        category="airlines", verification_status="VERIFIED", company_approval="APPROVED",
        is_active=True, verified=True, mcc_channel_verified=False, data_source="test",
    )
    other_merchant = Merchant(
        organization_id=org.id, merchant_code="OTHER-TEST", name="Other Test", mcc="5399",
        category="other", verification_status="VERIFIED", company_approval="APPROVED",
        is_active=True, verified=True, mcc_channel_verified=False, data_source="test",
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


def captcha_fields():
    from app.captcha import issue

    challenge_id, answer, _image = issue()
    return {"captcha_id": challenge_id, "captcha_answer": answer}


def finish_login(client, email, password="testing-password-123"):
    from app.email_otp import latest_outbox_code

    response = client.post("/api/auth/login", data={"username": email, "password": password, **captcha_fields()})
    if response.status_code != 200:
        return response
    body = response.json()
    if body.get("access_token"):
        return response
    code = body.get("demo_code") or latest_outbox_code(email)
    assert code, f"expected an email verification code for {email}"
    return client.post("/api/auth/mfa", json={"mfa_token": body["mfa_token"], "code": code})


def login(client, email, password="testing-password-123"):
    response = finish_login(client, email, password)
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_payment_success_rejection_and_ledger_verification(client):
    http, Session = client
    setup_data(Session)
    headers = login(http, "employee@test.local")
    body = {
        "token_uid": "99999999-8888-4777-8777-666666666666",
        "merchant_code": "AIR-TEST",
        "amount": "1200.00",
        "idempotency_key": "pay-accept-1",
    }
    missing_token = http.post(
        "/api/payments",
        json={**body, "token_uid": "00000000-0000-4000-8000-000000000000", "idempotency_key": "pay-missing-1"},
        headers=headers,
    )
    assert missing_token.status_code == 404
    assert missing_token.json()["code"] == "ALLOCATION_NOT_FOUND"
    assert missing_token.json()["approved"] is False
    accepted = http.post("/api/payments", json=body, headers=headers)
    assert accepted.status_code == 200
    assert accepted.json()["approved"] is True
    assert accepted.json()["code"] == "APPROVED"
    assert accepted.json()["receipt"]["ledger_transaction_id"]
    body["merchant_code"] = "OTHER-TEST"
    body["idempotency_key"] = "pay-reject-category"
    rejected = http.post("/api/payments", json=body, headers=headers)
    assert rejected.status_code == 403
    assert rejected.json()["code"] == "CATEGORY_NOT_ALLOWED"
    assert rejected.json()["approved"] is False
    # Purpose denials are final — Finance cannot unlock company money for other uses.
    request = http.post("/api/exceptions", json={
        "transaction_id": rejected.json()["transaction"]["id"],
        "justification": "This out-of-policy category is required for urgent business travel.",
    }, headers=headers)
    assert request.status_code == 422
    finance_headers = login(http, "finance@test.local")
    employee_records = http.get("/api/employees", headers=finance_headers)
    assert employee_records.status_code == 200
    assert all("password_hash" not in person for person in employee_records.json())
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
    assert first.json()["returned_to_company_wallet"] == "500.00"
    assert second.json()["returned_to_treasury"] == "0.00"
    assert second.json()["processed"] == 0
    db = Session()
    treasury = db.get(PlatformSetting, "treasury_balance")
    expired = db.query(Token).filter_by(token_uid="77777777-6666-4555-8555-444444444444").one()
    assert expired.status == "expired"
    assert expired.remaining == Decimal("0")
    assert Decimal(str(treasury.value["value"])) == Decimal("960500.00")
    db.close()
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


def test_me_includes_organization_name(client):
    http, Session = client
    setup_data(Session)
    me = http.get("/api/auth/me", headers=login(http, "employee@test.local")).json()
    assert me["role"] == "employee"
    assert me["organization_name"] == "API Test Org"


def test_timestamps_are_serialized_with_utc_offset(client):
    """SQLite returns naive datetimes; the API must still tag them as UTC so the UI shows local time correctly."""
    http, Session = client
    setup_data(Session)
    headers = login(http, "employee@test.local")
    tokens = http.get("/api/tokens", headers=headers).json()
    assert tokens and tokens[0]["valid_until"].endswith("+00:00")
    rows = http.get("/api/transactions", headers=headers).json()["items"]
    assert rows and rows[0]["created_at"].endswith("+00:00")


def test_super_admin_platform_overview(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    db.add(User(
        email="superadmin@test.local",
        full_name="Test Super Admin",
        password_hash=hash_password("testing-password-123"),
        role="super_admin",
    ))
    db.commit()
    db.close()
    rejected = http.post("/api/auth/login", data={
        "username": "employee@test.local", "password": "wrong-password-123", **captcha_fields(),
    })
    assert rejected.status_code == 401
    body = http.get("/api/dashboard", headers=login(http, "superadmin@test.local")).json()
    platform = body["platform"]
    assert platform["organization_count"] == 1
    assert platform["subscription_billed"] is False
    assert platform["ledger_balanced"] is True
    assert platform["audit_chain_intact"] is True
    assert platform["services_up"] is True
    assert platform["payments_this_month"] == 0
    assert platform["failed_logins_today"] >= 1
    assert len(platform["payments_this_week"]) == 7
    assert sum(day["count"] for day in platform["payments_this_week"]) == 0
    assert all("amount" in day and "rejected" in day for day in platform["payments_this_week"])
    org = platform["organizations"][0]
    assert org["name"] == "API Test Org"
    assert org["plan"] == "PoC"
    assert org["status"] == "active"
    assert org["users"] == 5
    finance = http.get("/api/dashboard", headers=login(http, "finance@test.local")).json()
    assert "platform" not in finance


def test_dashboard_escrow_balance_uses_milestone_flag_not_policy_name(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    escrow_policy = db.query(Policy).filter(Policy.name == "Test Vendor Escrow").one()
    escrow_policy.name = "Vendor Advance Q4"  # no longer contains the word "escrow"
    db.commit()
    db.close()
    dashboard = http.get("/api/dashboard", headers=login(http, "finance@test.local")).json()
    assert Decimal(dashboard["escrow_balance"]) == Decimal("10000.00")


def test_seed_reset_passwords_rehashes_demo_accounts(client, monkeypatch):
    from app import seed as seed_module
    from app.security import verify_password

    _, Session = client
    db = Session()
    db.add(User(email="employee@erupeer.local", full_name="Demo Employee", role="employee",
                password_hash=hash_password("OldPassword-123456"), totp_secret="stored-secret", totp_enabled=True,
                pin_hash="stored-pin"))
    db.commit()
    db.close()

    class FakeSettings:
        demo_password = "NewLocalPassword-987"

    monkeypatch.setattr(seed_module, "get_settings", lambda: FakeSettings())
    monkeypatch.setattr(seed_module, "SessionLocal", Session)
    seed_module.reset_demo_passwords()
    db = Session()
    user = db.query(User).filter(User.email == "employee@erupeer.local").one()
    assert verify_password("NewLocalPassword-987", user.password_hash)
    assert not verify_password("OldPassword-123456", user.password_hash)
    assert user.totp_secret is None
    assert user.totp_enabled is False
    assert user.pin_hash is None
    db.close()


def test_password_change_access_toggle_and_audit(client):
    http, Session = client
    setup_data(Session)
    headers = login(http, "employee@test.local")
    wrong = http.post("/api/auth/change-password", headers=headers, json={
        "current_password": "not-the-password", "new_password": "a-brand-new-password",
    })
    assert wrong.status_code == 400
    changed = http.post("/api/auth/change-password", headers=headers, json={
        "current_password": "testing-password-123", "new_password": "a-brand-new-password",
    })
    assert changed.status_code == 200
    assert finish_login(http, "employee@test.local", "a-brand-new-password").status_code == 200
    employee_id = http.get("/api/auth/me", headers=headers).json()["id"]
    admin = login(http, "orgadmin@test.local")
    turned_off = http.patch(f"/api/users/{employee_id}/access", headers=admin, json={"is_active": False})
    assert turned_off.status_code == 200
    assert finish_login(http, "employee@test.local", "a-brand-new-password").status_code == 401
    assert http.get("/api/auth/me", headers=headers).status_code == 401
    audit = http.get("/api/audit", headers=admin)
    assert audit.status_code == 200
    actions = [row["action"] for row in audit.json()]
    assert "account.password_changed" in actions
    assert "account.access_changed" in actions
    assert http.get("/api/audit", headers=headers).status_code == 401


def test_super_admin_sees_audit_across_organizations(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    db.add(User(
        email="superadmin@test.local",
        full_name="Test Super Admin",
        password_hash=hash_password("testing-password-123"),
        role="super_admin",
    ))
    db.commit()
    db.close()
    headers = login(http, "superadmin@test.local")
    created = http.post("/api/organizations", headers=headers, json={"name": "Second Org"})
    assert created.status_code == 200
    org_admin = login(http, "orgadmin@test.local")
    merchant = http.post("/api/merchants", headers=org_admin, json={
        "merchant_code": "NEW-TEST", "name": "New Test", "mcc": "4511",
    })
    assert merchant.status_code == 200
    audit = http.get("/api/audit", headers=headers)
    assert audit.status_code == 200
    rows = audit.json()
    created_row = next(row for row in rows if row["action"] == "organization.created")
    assert created_row["organization_name"] is None
    assert created_row["actor_name"] == "Test Super Admin"
    assert any(row["action"] == "merchant.created" and row["organization_name"] == "API Test Org" for row in rows)
    finance = login(http, "finance@test.local")
    finance_actions = [row["action"] for row in http.get("/api/audit", headers=finance).json()]
    assert "merchant.created" in finance_actions
    assert "organization.created" not in finance_actions


def test_role_workspace_matches_signed_in_role(client):
    http, Session = client
    setup_data(Session)
    employee = login(http, "employee@test.local")
    body = http.get("/api/workspace", headers=employee)
    assert body.status_code == 200
    payload = body.json()
    assert payload["role"] == "employee"
    assert payload["organization"] == "API Test Org"
    assert Decimal(payload["wallet"]["spendable"]) == Decimal("30000.00")
    admin = login(http, "orgadmin@test.local")
    admin_body = http.get("/api/workspace", headers=admin).json()
    assert admin_body["role"] == "org_admin"
    assert any(person["email"] == "employee@test.local" for person in admin_body["users"])
    assert any(merchant["code"] == "AIR-TEST" and merchant["status"] == "Verified" for merchant in admin_body["merchants"])
    finance = login(http, "finance@test.local")
    finance_body = http.get("/api/workspace", headers=finance).json()
    assert finance_body["role"] == "finance"
    assert Decimal(finance_body["treasury_balance"]) > 0
    vendor = login(http, "vendor@test.local")
    vendor_body = http.get("/api/workspace", headers=vendor).json()
    assert vendor_body["role"] == "vendor"
    assert "invoices" in vendor_body


def test_employee_can_pay_only_admin_allowed_merchants_by_qr(client):
    http, Session = client
    setup_data(Session)
    from app.merchant_codes import qr_payload

    employee = login(http, "employee@test.local")
    workspace = http.get("/api/workspace", headers=employee).json()
    assert [merchant["code"] for merchant in workspace["merchants"]] == ["AIR-TEST"]
    resolved = http.post("/api/merchants/resolve", json={"code": qr_payload("AIR-TEST")}, headers=employee)
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["code"] == "AIR-TEST"
    blocked = http.post("/api/merchants/resolve", json={"code": "OTHER-TEST"}, headers=employee)
    assert blocked.status_code == 403
    tampered = qr_payload("AIR-TEST").replace("sig=", "sig=dead", 1)
    assert http.post("/api/merchants/resolve", json={"code": tampered}, headers=employee).status_code == 422
    paid = http.post("/api/payments", json={
        "token_uid": "99999999-8888-4777-8777-666666666666",
        "merchant_code": qr_payload("AIR-TEST"),
        "amount": "10.00",
        "idempotency_key": "pay-qr-1",
    }, headers=employee)
    assert paid.status_code == 200, paid.text
    assert paid.json()["approved"] is True
    assert paid.json()["transaction"]["to_account"] == "merchant:AIR-TEST"
    admin = login(http, "orgadmin@test.local")
    catalog = http.get("/api/merchants/catalog", headers=admin)
    assert catalog.status_code == 200
    assert any(item["code"] == "AIR-INDIA" for item in catalog.json())
    assert all(item.get("provider_merchant_id") in (None, "") for item in catalog.json())
    assert http.get("/api/merchants/catalog", headers=employee).status_code == 403
    allowed = http.post("/api/merchants/allow", json={"merchant_code": "HTL-TAJ-MGR"}, headers=admin)
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["provider_merchant_id"] is None
    assert allowed.json()["mcc_channel_verified"] is False
    qr = http.get(f"/api/merchants/{allowed.json()['id']}/qr", headers=admin)
    assert qr.status_code == 200
    assert qr.json()["payload"].startswith("erupee://pay?merchant=HTL-TAJ-MGR&sig=")
    outside_policy = http.post("/api/merchants/resolve", json={"code": qr.json()["payload"]}, headers=employee)
    assert outside_policy.status_code == 403


def test_super_admin_lists_admin_email_and_temporary_password(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    db.add(User(
        email="superadmin@test.local",
        full_name="Test Super Admin",
        password_hash=hash_password("testing-password-123"),
        role="super_admin",
    ))
    db.commit()
    org_id = db.query(Organization).one().id
    db.close()
    headers = login(http, "superadmin@test.local")
    created = http.post(f"/api/organizations/{org_id}/admin", headers=headers, json={
        "email": "new.admin@test.local",
        "full_name": "New Admin",
        "password": "TemporaryAdmin-123",
    })
    assert created.status_code == 200
    assert "password" not in created.json()
    listed = http.get("/api/organization-admins", headers=headers)
    assert listed.status_code == 200
    row = next(item for item in listed.json() if item["email"] == "new.admin@test.local")
    assert row["password"] == "TemporaryAdmin-123"
    assert row["full_name"] == "New Admin"
    assert row["organization_name"] == "API Test Org"
    assert "password_hash" not in row
    employee = login(http, "employee@test.local")
    assert http.get("/api/organization-admins", headers=employee).status_code == 403
    admin_headers = login(http, "new.admin@test.local", "TemporaryAdmin-123")
    changed = http.post("/api/auth/change-password", headers=admin_headers, json={
        "current_password": "TemporaryAdmin-123",
        "new_password": "ReplacementAdmin-123",
    })
    assert changed.status_code == 200
    updated = next(item for item in http.get("/api/organization-admins", headers=headers).json() if item["email"] == "new.admin@test.local")
    assert updated["password"] is None


def test_org_admin_and_super_admin_can_reset_passwords(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    db.add(User(
        email="superadmin@test.local",
        full_name="Test Super Admin",
        password_hash=hash_password("testing-password-123"),
        role="super_admin",
    ))
    employee_id = db.query(User).filter(User.email == "employee@test.local").one().id
    admin_id = db.query(User).filter(User.email == "orgadmin@test.local").one().id
    db.commit()
    db.close()
    org_admin = login(http, "orgadmin@test.local")
    reset_employee = http.post(f"/api/users/{employee_id}/password", headers=org_admin, json={
        "password": "EmployeeTemp-4567",
    })
    assert reset_employee.status_code == 200, reset_employee.text
    assert reset_employee.json()["password_set"] is True
    assert login(http, "employee@test.local", "EmployeeTemp-4567")
    assert http.post(f"/api/users/{admin_id}/password", headers=org_admin, json={
        "password": "ShouldNotWork-123",
    }).status_code == 404
    super_admin = login(http, "superadmin@test.local")
    reset_admin = http.post(f"/api/users/{admin_id}/password", headers=super_admin, json={
        "password": "OrgAdminTemp-9876",
    })
    assert reset_admin.status_code == 200, reset_admin.text
    assert login(http, "orgadmin@test.local", "OrgAdminTemp-9876")
    listed = next(item for item in http.get("/api/organization-admins", headers=super_admin).json() if item["id"] == admin_id)
    assert listed["password"] == "OrgAdminTemp-9876"
    assert http.post(f"/api/users/{employee_id}/password", headers=super_admin, json={
        "password": "PlatformCannot-123",
    }).status_code == 403


def test_retiring_a_policy_rejects_new_payments(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    policy_id = db.query(Policy).filter(Policy.name == "Test Travel").one().id
    db.close()
    finance = login(http, "finance@test.local")
    retired = http.post(f"/api/policies/{policy_id}/status", headers=finance, json={"status": "inactive"})
    assert retired.status_code == 200
    employee = login(http, "employee@test.local")
    payment = http.post("/api/payments", headers=employee, json={
        "token_uid": "99999999-8888-4777-8777-666666666666",
        "merchant_code": "AIR-TEST",
        "amount": "100.00",
        "idempotency_key": "pay-retired-1",
    })
    assert payment.status_code == 404
    assert payment.json()["approved"] is False
    assert payment.json()["code"] == "ALLOCATION_NOT_FOUND"
    assert http.get("/api/ledger/verify", headers=finance).json()["valid"] is True


def test_login_requires_captcha_then_authenticator_code(client):
    http, Session = client
    setup_data(Session)
    picture = http.get("/api/auth/captcha")
    assert picture.status_code == 200
    body = picture.json()
    import base64

    image = base64.b64decode(body["image_png"])
    assert body["captcha_id"] and image.startswith(b"\x89PNG")
    assert b"<text" not in image and "answer" not in body and "password" not in body

    missing = http.post("/api/auth/login", data={"username": "employee@test.local", "password": "testing-password-123"})
    assert missing.status_code == 400
    wrong = http.post("/api/auth/login", data={
        "username": "employee@test.local",
        "password": "testing-password-123",
        **captcha_fields(),
        "captcha_answer": "ZZZZZ",
    })
    assert wrong.status_code == 400

    challenge_id, answer, _svg = __import__("app.captcha", fromlist=["issue"]).issue()
    reused = {"username": "employee@test.local", "password": "testing-password-123", "captcha_id": challenge_id, "captcha_answer": answer}
    first = http.post("/api/auth/login", data=reused)
    assert first.status_code == 200
    assert first.json()["access_token"] is None
    assert first.json()["mfa_required"] is True
    assert first.json()["mfa_setup_required"] is False
    assert first.json()["email_hint"]
    assert first.json()["demo_code"]
    assert first.json()["manual_key"] is None
    assert first.json()["qr_svg"] is None
    assert http.post("/api/auth/login", data=reused).status_code == 400
    assert http.get("/api/auth/me", headers={"Authorization": f"Bearer {first.json()['mfa_token']}"}).status_code == 401

    bad_code = http.post("/api/auth/mfa", json={"mfa_token": first.json()["mfa_token"], "code": "000000"})
    assert bad_code.status_code == 401
    good = http.post("/api/auth/mfa", json={
        "mfa_token": first.json()["mfa_token"],
        "code": first.json()["demo_code"],
    })
    assert good.status_code == 200
    assert good.json()["access_token"]
    assert http.get("/api/auth/me", headers={"Authorization": f"Bearer {good.json()['access_token']}"}).status_code == 200

    second = http.post("/api/auth/login", data={
        "username": "employee@test.local", "password": "testing-password-123", **captcha_fields(),
    })
    assert second.status_code == 200
    assert second.json()["mfa_required"] is True
    assert second.json()["demo_code"]
    confirmed = http.post("/api/auth/mfa", json={
        "mfa_token": second.json()["mfa_token"],
        "code": second.json()["demo_code"],
    })
    assert confirmed.status_code == 200
    assert confirmed.json()["access_token"]
