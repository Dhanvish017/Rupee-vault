from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.models import Organization, PlatformSetting, User
from app.security import create_access_token, hash_password


def _make_org(Session):
    db = Session()
    org = Organization(name="Finance Services Test Org")
    db.add(org)
    db.add(PlatformSetting(key="treasury_balance", value={"value": "50000000.00"}))
    db.flush()
    finance = User(
        email="finance.finance-test@test.local",
        full_name="Finance Test",
        password_hash=hash_password("testing-password-123"),
        role="finance",
        organization_id=org.id,
    )
    admin = User(
        email="admin.finance-test@test.local",
        full_name="Admin Test",
        password_hash=hash_password("testing-password-123"),
        role="org_admin",
        organization_id=org.id,
    )
    db.add_all([finance, admin])
    db.commit()
    finance_token = create_access_token(finance)
    admin_token = create_access_token(admin)
    return finance_token, admin_token


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_admin_enables_finance_service_and_finance_pays(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    workspace = http.get("/api/workspace", headers=_auth(admin_token)).json()
    services = {row["key"]: row for row in workspace["finance_services"]}
    assert "electricity" in services
    assert services["electricity"]["enabled"] is False

    response = http.patch(
        "/api/finance/services/electricity",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    assert response.status_code == 200, response.text
    assert response.json()["enabled"] is True

    # Admin cannot configure amounts.
    forbidden = http.patch(
        "/api/finance/services/electricity",
        json={"amount": "100"},
        headers=_auth(admin_token),
    )
    assert forbidden.status_code == 403

    due = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat()
    configured = http.patch(
        "/api/finance/services/electricity",
        json={
            "amount": "8420",
            "billing_cycle": "monthly",
            "provider_name": "BESCOM",
            "account_reference": "BLR-123",
            "next_due_date": due,
        },
        headers=_auth(finance_token),
    )
    assert configured.status_code == 200, configured.text
    assert configured.json()["amount"] == "8420.00"

    payment = http.post(
        "/api/finance/services/electricity/pay",
        headers=_auth(finance_token),
    )
    assert payment.status_code == 200, payment.text
    body = payment.json()
    assert body["status"] == "settled"
    assert body["reference"].startswith("FSP-")
    assert body["ledger_transaction_id"]

    budget = http.get("/api/finance/budget", headers=_auth(finance_token)).json()
    assert budget["spent_this_month"] == "8420.00"

    # Finance workspace exposes the enabled service and payment history.
    finance_workspace = http.get("/api/workspace", headers=_auth(finance_token)).json()
    assert any(row["key"] == "electricity" and row["enabled"] for row in finance_workspace["finance_services"])
    assert finance_workspace["finance_payments"][0]["service_key"] == "electricity"

    # The payment was debited from the simulated company wallet.
    db = Session()
    try:
        treasury = db.get(PlatformSetting, "treasury_balance")
        assert treasury.value["value"] == "49991580.00"
    finally:
        db.close()


def test_payment_ignores_client_amount_and_debits_company_wallet(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/office_rent",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    http.patch(
        "/api/finance/services/office_rent",
        json={"amount": "50000", "billing_cycle": "monthly"},
        headers=_auth(finance_token),
    )

    # The client sends a smaller amount, but the server charges the configured value.
    payment = http.post(
        "/api/finance/services/office_rent/pay",
        json={"amount": "1"},
        headers=_auth(finance_token),
    )
    assert payment.status_code == 200, payment.text
    assert payment.json()["amount"] == "50000.00"

    workspace = http.get("/api/workspace", headers=_auth(finance_token)).json()
    assert workspace["treasury_balance"] == "49950000.00"


def test_first_time_bill_setup_auto_refreshes_on_workspace_load(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/drinking_water",
        json={"enabled": True},
        headers=_auth(admin_token),
    )

    # First-time setup only saves the provider and account number.
    configured = http.patch(
        "/api/finance/services/drinking_water",
        json={"provider_name": "Aqua Supplier", "account_reference": "WTR-7788"},
        headers=_auth(finance_token),
    )
    assert configured.status_code == 200, configured.text
    assert configured.json()["amount"] is None

    # Opening the Finance workspace auto-fetches the current bill.
    workspace = http.get("/api/workspace", headers=_auth(finance_token)).json()
    water = next(row for row in workspace["finance_services"] if row["key"] == "drinking_water")
    assert water["amount"] is not None
    assert Decimal(water["amount"]) > 0
    assert water["configured"] is True
    assert water["metadata"]["bill_provider"] == "simulated"
    assert water["metadata"]["bill_period"]


def test_autopay_settles_due_service_and_budget_blocks_over_spend(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/office_rent",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    past_due = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    http.patch(
        "/api/finance/services/office_rent",
        json={
            "amount": "250000",
            "billing_cycle": "monthly",
            "next_due_date": past_due,
            "autopay_enabled": True,
        },
        headers=_auth(finance_token),
    )

    # Loading the Finance workspace runs the lazy AutoPay scheduler.
    workspace = http.get("/api/workspace", headers=_auth(finance_token)).json()
    payments = [row for row in workspace["finance_payments"] if row["service_key"] == "office_rent"]
    assert len(payments) == 1
    assert payments[0]["autopay"] is True
    rent = next(row for row in workspace["finance_services"] if row["key"] == "office_rent")
    assert rent["next_due_date"] is not None

    # Turning AutoPay off falls back to reminders automatically.
    off = http.patch(
        "/api/finance/services/office_rent",
        json={"autopay_enabled": False},
        headers=_auth(finance_token),
    )
    assert off.status_code == 200, off.text
    assert off.json()["autopay_enabled"] is False
    assert off.json()["reminder_enabled"] is True

    response = http.patch(
        "/api/finance/budget",
        json={"annual_budget": "6000000", "monthly_budget": "100000"},
        headers=_auth(admin_token),
    )
    assert response.status_code == 200, response.text
    assert response.json()["spent_this_month"] == "250000.00"

    blocked = http.post(
        "/api/finance/services/electricity/pay",
        json={},
        headers=_auth(finance_token),
    )
    # Electricity is disabled, so the first failure is the enabled check.
    assert blocked.status_code == 409


def test_software_subscriptions_recharge_and_org_admin_cannot_pay(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/software_subscriptions",
        json={"enabled": True},
        headers=_auth(admin_token),
    )

    blocked = http.post(
        "/api/finance/subscriptions",
        json={"provider_name": "Cursor", "amount": "20000"},
        headers=_auth(admin_token),
    )
    assert blocked.status_code == 403

    created = http.post(
        "/api/finance/subscriptions",
        json={
            "provider_name": "Cursor",
            "plan_name": "Business",
            "seats": 12,
            "amount": "20000",
            "billing_cycle": "monthly",
            "autopay_enabled": True,
            "account_reference": "company-cursor",
        },
        headers=_auth(finance_token),
    )
    assert created.status_code == 200, created.text
    subscription = created.json()
    assert subscription["provider_name"] == "Cursor"
    assert subscription["seats"] == 12
    assert subscription["autopay_enabled"] is True

    payment = http.post(
        f"/api/finance/subscriptions/{subscription['id']}/pay",
        headers=_auth(finance_token),
    )
    assert payment.status_code == 200, payment.text
    assert payment.json()["service_key"] == "software_subscriptions"

    listed = http.get("/api/finance/subscriptions", headers=_auth(finance_token)).json()
    assert listed["subscriptions"][0]["amount"] == "20000.00"


def test_bill_fetch_requires_account_then_stores_simulated_amount(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/internet_wifi",
        json={"enabled": True},
        headers=_auth(admin_token),
    )

    # A disabled service cannot be bill-fetched even with an account number.
    disabled = http.post(
        "/api/finance/bills/electricity/fetch",
        json={"account_reference": "ELEC-123"},
        headers=_auth(finance_token),
    )
    assert disabled.status_code == 409

    missing = http.post(
        "/api/finance/services/internet_wifi/bill",
        json={},
        headers=_auth(finance_token),
    )
    assert missing.status_code == 409

    fetched = http.post(
        "/api/finance/services/internet_wifi/bill",
        json={"provider_name": "Office Fibre", "account_reference": "NET-9988"},
        headers=_auth(finance_token),
    )
    assert fetched.status_code == 200, fetched.text
    body = fetched.json()
    assert body["configured"] is True
    assert Decimal(body["amount"]) > 0
    assert body["next_due_date"]
    assert body["metadata"]["bill_provider"] == "simulated"


def test_budget_blocks_enabled_service_payment(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/electricity",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    http.patch(
        "/api/finance/services/electricity",
        json={"amount": "5000", "billing_cycle": "monthly"},
        headers=_auth(finance_token),
    )
    http.patch(
        "/api/finance/budget",
        json={"annual_budget": "100000", "monthly_budget": "4000"},
        headers=_auth(finance_token),
    )

    blocked = http.post(
        "/api/finance/services/electricity/pay",
        json={},
        headers=_auth(finance_token),
    )
    assert blocked.status_code == 409
    assert "monthly corporate budget" in blocked.json()["detail"]

    # Raising the envelope allows the same payment.
    http.patch(
        "/api/finance/budget",
        json={"annual_budget": "100000", "monthly_budget": "10000"},
        headers=_auth(finance_token),
    )
    paid = http.post(
        "/api/finance/services/electricity/pay",
        json={},
        headers=_auth(finance_token),
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["amount"] == "5000.00"


def test_subscription_edit_pause_and_autopay_reminder_switch(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/software_subscriptions",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    due = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    created = http.post(
        "/api/finance/subscriptions",
        json={
            "provider_name": "Claude",
            "plan_name": "Team",
            "seats": 4,
            "amount": "8000",
            "billing_cycle": "monthly",
            "next_due_date": due,
            "reminder_enabled": True,
        },
        headers=_auth(finance_token),
    )
    assert created.status_code == 200, created.text
    subscription_id = created.json()["id"]

    reminders = http.get("/api/finance/reminders", headers=_auth(finance_token)).json()["reminders"]
    assert any(row["id"] == f"subscription-{subscription_id}" for row in reminders)

    # Enabling AutoPay turns the reminder off.
    autopay = http.patch(
        f"/api/finance/subscriptions/{subscription_id}",
        json={"autopay_enabled": True},
        headers=_auth(finance_token),
    )
    assert autopay.status_code == 200, autopay.text
    assert autopay.json()["autopay_enabled"] is True
    assert autopay.json()["reminder_enabled"] is False
    reminders = http.get("/api/finance/reminders", headers=_auth(finance_token)).json()["reminders"]
    assert not any(row["id"] == f"subscription-{subscription_id}" for row in reminders)

    # Turning AutoPay off restores reminders.
    off = http.patch(
        f"/api/finance/subscriptions/{subscription_id}",
        json={"autopay_enabled": False},
        headers=_auth(finance_token),
    )
    assert off.status_code == 200, off.text
    assert off.json()["autopay_enabled"] is False
    assert off.json()["reminder_enabled"] is True

    edited = http.patch(
        f"/api/finance/subscriptions/{subscription_id}",
        json={"provider_name": "Claude Pro", "seats": 9, "amount": "15000", "billing_cycle": "yearly"},
        headers=_auth(finance_token),
    )
    assert edited.status_code == 200, edited.text
    body = edited.json()
    assert body["provider_name"] == "Claude Pro"
    assert body["seats"] == 9
    assert body["amount"] == "15000.00"
    assert body["billing_cycle"] == "yearly"

    paused = http.patch(
        f"/api/finance/subscriptions/{subscription_id}",
        json={"status": "paused"},
        headers=_auth(finance_token),
    )
    assert paused.status_code == 200, paused.text
    assert paused.json()["status"] == "paused"
    blocked = http.post(
        f"/api/finance/subscriptions/{subscription_id}/pay",
        headers=_auth(finance_token),
    )
    assert blocked.status_code == 409
    reminders = http.get("/api/finance/reminders", headers=_auth(finance_token)).json()["reminders"]
    assert not any(row["id"] == f"subscription-{subscription_id}" for row in reminders)

    resumed = http.patch(
        f"/api/finance/subscriptions/{subscription_id}",
        json={"status": "active"},
        headers=_auth(finance_token),
    )
    assert resumed.status_code == 200, resumed.text
    paid = http.post(
        f"/api/finance/subscriptions/{subscription_id}/pay",
        headers=_auth(finance_token),
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["service_key"] == "software_subscriptions"


def test_finance_cannot_enable_and_admin_disable_blocks_payment(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    forbidden = http.patch(
        "/api/finance/services/office_rent",
        json={"enabled": True},
        headers=_auth(finance_token),
    )
    assert forbidden.status_code == 403

    http.patch(
        "/api/finance/services/office_rent",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    http.patch(
        "/api/finance/services/office_rent",
        json={"amount": "30000", "billing_cycle": "monthly", "autopay_enabled": True},
        headers=_auth(finance_token),
    )

    disabled = http.patch(
        "/api/finance/services/office_rent",
        json={"enabled": False},
        headers=_auth(admin_token),
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["enabled"] is False
    assert disabled.json()["autopay_enabled"] is False

    blocked_pay = http.post(
        "/api/finance/services/office_rent/pay",
        headers=_auth(finance_token),
    )
    assert blocked_pay.status_code == 409
    blocked_config = http.patch(
        "/api/finance/services/office_rent",
        json={"amount": "1000"},
        headers=_auth(finance_token),
    )
    assert blocked_config.status_code == 409


def test_clearing_amount_requires_reconfiguration_before_payment(client):
    http, Session = client
    finance_token, admin_token = _make_org(Session)

    http.get("/api/workspace", headers=_auth(admin_token))
    http.patch(
        "/api/finance/services/housekeeping",
        json={"enabled": True},
        headers=_auth(admin_token),
    )
    http.patch(
        "/api/finance/services/housekeeping",
        json={
            "amount": "9000",
            "billing_cycle": "monthly",
            "next_due_date": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
        },
        headers=_auth(finance_token),
    )
    cleared = http.patch(
        "/api/finance/services/housekeeping",
        json={"amount": None},
        headers=_auth(finance_token),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["amount"] is None
    assert cleared.json()["configured"] is False

    blocked = http.post(
        "/api/finance/services/housekeeping/pay",
        headers=_auth(finance_token),
    )
    assert blocked.status_code == 409
