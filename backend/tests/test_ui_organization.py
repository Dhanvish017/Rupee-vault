"""Tests for the additive React UI organization adapter router."""

import uuid
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select

from app.captcha import issue
from app.email_otp import latest_outbox_code
from app.ledger import append_transaction
from app.main import app
from app.models import AuditEvent, FinanceService, Organization, Policy, Token, User, utcnow
from app.rate_limit import limiter
from app.security import hash_password
from app.ui_organization import router

# The integrating change adds app.include_router(router) in main.py. Register it
# here too when the test suite is run against a checkout where that integration
# has not landed yet, without duplicating routes when it has.
if not any(
    getattr(route, "path", "").startswith("/api/organization/") for route in app.routes
):
    app.include_router(router)

PASSWORD = "OrgAdminPassword123!"


def seed_person(Session, org, email, role="org_admin"):
    db = Session()
    person = User(
        email=email,
        full_name=email.split("@")[0].replace(".", " ").title(),
        password_hash=hash_password(PASSWORD),
        role=role,
        organization_id=org.id if hasattr(org, "id") else org,
    )
    db.add(person)
    db.commit()
    person_id = person.id
    org_id = person.organization_id
    db.close()
    return org_id, person_id


def seed_context(Session, name, email, role="org_admin"):
    db = Session()
    org = Organization(name=name, plan="Enterprise", status="active")
    db.add(org)
    db.flush()
    person = User(
        email=email,
        full_name=name,
        password_hash=hash_password(PASSWORD),
        role=role,
        organization_id=org.id,
    )
    db.add(person)
    db.commit()
    ids = (org.id, person.id)
    db.close()
    return ids


def sign_in(api, email):
    limiter.reset()
    challenge_id, answer, _image = issue()
    response = api.post(
        "/api/auth/login",
        data={
            "username": email,
            "password": PASSWORD,
            "captcha_id": challenge_id,
            "captcha_answer": answer,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mfa_required"] is True
    code = body.get("demo_code") or latest_outbox_code(email)
    assert code
    mfa = api.post("/api/auth/mfa", json={"mfa_token": body["mfa_token"], "code": code})
    assert mfa.status_code == 200, mfa.text
    return {"Authorization": f"Bearer {mfa.json()['access_token']}"}


def seed_money(Session, org_id, actor_id):
    db = Session()
    policy = Policy(
        organization_id=org_id,
        name="Test corporate allocation",
        config={"budget_remaining": "1000.00"},
        status="active",
    )
    db.add(policy)
    db.flush()
    token = Token(
        token_uid=str(uuid.uuid4()),
        organization_id=org_id,
        owner_id=actor_id,
        policy_id=policy.id,
        initial_amount=Decimal("1000.00"),
        remaining=Decimal("600.00"),
        valid_until=utcnow() + timedelta(days=30),
    )
    db.add(token)
    db.flush()
    append_transaction(
        db, org_id, "issuance", Decimal("1000.00"), "treasury",
        f"token:{token.token_uid}", "settled", actor_id, token,
    )
    append_transaction(
        db, org_id, "payment", Decimal("400.00"), f"token:{token.token_uid}",
        "merchant:TEST", "settled", actor_id, token,
    )
    db.commit()
    db.close()


def seed_service(Session, org_id, key="office_rent"):
    db = Session()
    db.add(
        FinanceService(
            organization_id=org_id,
            service_key=key,
            name="Office Rent",
            description="Commercial lease",
            enabled=False,
            configured=False,
            meta={},
        )
    )
    db.commit()
    db.close()


def test_organization_routes_require_auth_and_reject_employee_writes(client):
    api, Session = client
    org_id, _admin_id = seed_context(Session, "Guard Org", "guard.admin@test.local")
    seed_person(Session, org_id, "guard.employee@test.local", role="employee")

    assert api.get("/api/organization/profile").status_code == 401
    assert api.get("/api/organization/dashboard").status_code == 401
    assert api.post("/api/organization/support/tickets", json={}).status_code == 401

    employee = sign_in(api, "guard.employee@test.local")
    forbidden = api.post(
        "/api/organization/employees",
        json={"name": "Blocked", "email": "blocked@test.local"},
        headers=employee,
    )
    assert forbidden.status_code == 403
    assert api.put(
        "/api/organization/profile",
        json={"name": "Blocked"},
        headers=employee,
    ).status_code == 403
    assert api.post(
        "/api/organization/departments",
        json={"name": "Blocked", "code": "BLOCK"},
        headers=employee,
    ).status_code == 403

    admin = sign_in(api, "guard.admin@test.local")
    profile = api.get("/api/organization/profile", headers=admin)
    assert profile.status_code == 200, profile.text
    assert profile.json()["organization"]["name"] == "Guard Org"


def test_org_isolation_and_state_change_audit(client):
    api, Session = client
    first_org, first_admin = seed_context(Session, "First Org", "first.admin@test.local")
    second_org, second_admin = seed_context(Session, "Second Org", "second.admin@test.local")
    first = sign_in(api, "first.admin@test.local")
    second = sign_in(api, "second.admin@test.local")

    department = api.post(
        "/api/organization/departments",
        json={"name": "Engineering", "code": "ENG", "budget_paise": 5000000},
        headers=first,
    )
    assert department.status_code == 200, department.text
    department_id = department.json()["id"]

    vendor = api.post(
        "/api/organization/vendors",
        json={"name": "First Vendor", "vendor_code": "FV-1", "category": "services"},
        headers=first,
    )
    assert vendor.status_code == 200, vendor.text

    ticket = api.post(
        "/api/organization/support/tickets",
        json={"subject": "Need help", "message": "Please assist", "category": "Billing"},
        headers=first,
    )
    assert ticket.status_code == 200, ticket.text
    assert ticket.json()["ticketNumber"].startswith("TKT-")

    policy = api.post(
        "/api/organization/policies",
        json={"policy_name": "Quarterly travel", "requested_amount_paise": 10000000},
        headers=first,
    )
    assert policy.status_code == 200, policy.text
    policy_id = policy.json()["policyId"]

    assert api.get("/api/organization/departments", headers=second).json() == {"departments": []}
    assert api.get("/api/organization/vendors", headers=second).json() == {
        "vendors": [],
        "merchants": [],
    }
    assert api.get("/api/organization/support/tickets", headers=second).json() == {"tickets": []}
    assert api.get("/api/organization/policies", headers=second).json() == {"policies": []}
    assert api.put(
        f"/api/organization/departments/{department_id}",
        json={"name": "Hacked", "code": "HACK"},
        headers=second,
    ).status_code == 404
    assert api.post(
        f"/api/organization/policies/{policy_id}/approve",
        json={"comments": "no"},
        headers=second,
    ).status_code == 404
    assert api.patch(
        "/api/notifications/does-not-exist/read", headers=second
    ).status_code == 404

    db = Session()
    try:
        org_actions = {
            row.action
            for row in db.scalars(
                select(AuditEvent).where(AuditEvent.organization_id == first_org)
            ).all()
        }
        second_actions = {
            row.action
            for row in db.scalars(
                select(AuditEvent).where(AuditEvent.organization_id == second_org)
            ).all()
        }
    finally:
        db.close()
    for action in (
        "org.department_created",
        "org.vendor_created",
        "org.support_ticket_created",
        "org.policy_submitted",
    ):
        assert action in org_actions
        assert action not in second_actions
    assert first_org != second_org
    assert first_admin != second_admin


def test_dashboard_wallet_services_notifications_and_tickets(client):
    api, Session = client
    org_id, admin_id = seed_context(Session, "Finance Org", "finance.admin@test.local")
    admin = sign_in(api, "finance.admin@test.local")
    seed_money(Session, org_id, admin_id)
    seed_service(Session, org_id)

    created = api.post(
        "/api/organization/employees",
        json={
            "name": "Asha Rao",
            "email": "asha@test.local",
            "employee_id": "EMP-1001",
            "department_name": "Operations",
            "phone": "9999999999",
            "password": "",
        },
        headers=admin,
    )
    assert created.status_code == 200, created.text
    employee_id = created.json()["id"]

    db = Session()
    try:
        new_user = db.scalar(select(User).where(User.email == "asha@test.local"))
        assert new_user is not None
        assert new_user.role == "employee"
        assert new_user.provisioned_password and len(new_user.provisioned_password) >= 12
        assert new_user.password_hash != new_user.provisioned_password
    finally:
        db.close()

    dashboard = api.get("/api/organization/dashboard", headers=admin)
    assert dashboard.status_code == 200, dashboard.text
    body = dashboard.json()
    summary = body["summary"]
    assert isinstance(body["departments"], list)
    assert len(body["recentActivities"]) >= 1
    assert len(body["monthlyData"]) == 6
    assert summary["totalFundsPaise"] == 100000
    assert summary["availablePaise"] == 60000
    assert summary["allocatedPaise"] == 40000
    assert summary["reservedPaise"] == 0
    assert summary["totalExpensesPaise"] == 40000
    assert not any(key.endswith("_paise") for key in summary)
    assert summary["totalEmployees"] == 1

    wallet = api.get("/api/organization/wallet", headers=admin)
    assert wallet.status_code == 200, wallet.text
    wallet_body = wallet.json()
    assert wallet_body["wallet"]["total_funds_paise"] == 100000
    assert len(wallet_body["ledger"]) >= 2
    assert wallet_body["ledger"][0]["type"] == "payment"
    assert wallet_body["ledger"][0]["amount_paise"] == 40000
    assert wallet_body["ledger"][0]["balance_after_paise"] == 60000

    services = api.get("/api/organization/services", headers=admin)
    assert services.status_code == 200, services.text
    assert services.json()["services"][0]["service_key"] == "office_rent"
    assert services.json()["services"][0]["enabled"] == 0

    save = api.put(
        "/api/organization/services",
        json={
            "services": [
                {"service_key": "office_rent", "enabled": True, "name": "Office Rent - Org"}
            ]
        },
        headers=admin,
    )
    assert save.status_code == 200, save.text
    services_after = api.get("/api/organization/services", headers=admin).json()["services"]
    assert services_after[0]["enabled"] == 1
    assert services_after[0]["service_name"] == "Office Rent - Org"

    notes = api.get("/api/notifications", headers=admin)
    assert notes.status_code == 200, notes.text
    assert notes.json()["unreadCount"] == 2
    assert len(notes.json()["notifications"]) == 2
    first_id = notes.json()["notifications"][0]["id"]
    assert api.patch(f"/api/notifications/{first_id}/read", headers=admin).json() == {"success": True}
    assert api.get("/api/notifications", headers=admin).json()["unreadCount"] == 1
    assert api.post("/api/notifications/read-all", headers=admin).json() == {"success": True}
    assert api.get("/api/notifications", headers=admin).json()["unreadCount"] == 0

    ticket = api.post(
        "/api/organization/support/tickets",
        json={"subject": "Wallet question", "message": "Why is funds reserved?"},
        headers=admin,
    )
    assert ticket.status_code == 200, ticket.text
    assert ticket.json()["ticketNumber"].startswith("TKT-")
    tickets = api.get("/api/organization/support/tickets", headers=admin).json()["tickets"]
    assert len(tickets) == 1
    assert tickets[0]["user_email"] == "finance.admin@test.local"

    db = Session()
    try:
        actions = list(db.scalars(select(AuditEvent.action)).all())
    finally:
        db.close()
    for action in (
        "org.employee_created",
        "org.service_updated",
        "org.notification_read",
        "org.notifications_read_all",
        "org.support_ticket_created",
    ):
        assert action in actions

    status = api.patch(
        f"/api/organization/employees/{employee_id}/status",
        json={"status": "disabled"},
        headers=admin,
    )
    assert status.status_code == 200, status.text
    db = Session()
    try:
        disabled = db.scalar(select(User).where(User.email == "asha@test.local"))
        assert disabled is not None and disabled.is_active is False
    finally:
        db.close()
    employees = api.get("/api/organization/employees", headers=admin).json()["employees"]
    assert employees[0]["status"] == "disabled"


def test_profile_finance_users_subscription_policy_review_and_reports(client):
    api, Session = client
    org_id, _admin_id = seed_context(Session, "Governance Org", "gov.admin@test.local")
    admin = sign_in(api, "gov.admin@test.local")
    seed_person(Session, org_id, "gov.staff@test.local", role="employee")

    updated = api.put(
        "/api/organization/profile",
        json={
            "name": "Governance Org Updated",
            "contact_email": "office@gov.test.local",
            "dual_control_enabled": 1,
            "maker_checker_threshold": 75000,
        },
        headers=admin,
    )
    assert updated.status_code == 200, updated.text
    profile = api.get("/api/organization/profile", headers=admin).json()
    assert profile["organization"]["name"] == "Governance Org Updated"
    assert profile["organization"]["contact_email"] == "office@gov.test.local"
    assert profile["approvalRules"]["dual_control_enabled"] == 1
    assert profile["approvalRules"]["maker_checker_threshold"] == 75000

    finance = api.post(
        "/api/organization/finance-users",
        json={
            "name": "Nina Finance",
            "email": "nina@test.local",
            "designation": "Finance Approver",
            "permissions": ["VIEW_DASHBOARD", "APPROVE_CORPORATE_BUDGET"],
        },
        headers=admin,
    )
    assert finance.status_code == 200, finance.text
    finance_id = finance.json()["id"]
    finance_users = api.get("/api/organization/finance-users", headers=admin).json()["financeUsers"]
    assert len(finance_users) == 1
    assert "APPROVE_CORPORATE_BUDGET" in finance_users[0]["permissions_json"]
    changed = api.put(
        f"/api/organization/finance-users/{finance_id}",
        json={"designation": "Senior Approver", "permissions": ["VIEW_DASHBOARD"]},
        headers=admin,
    )
    assert changed.status_code == 200, changed.text

    policy = api.post(
        "/api/organization/policies",
        json={
            "policy_name": "Office supplies",
            "requested_amount_paise": 2500000,
            "daily_spending_limit_paise": 100000,
            "per_tx_limit_paise": 50000,
            "employee_ids": [],
            "merchant_codes": [],
        },
        headers=admin,
    )
    assert policy.status_code == 200, policy.text
    policy_id = policy.json()["policyId"]
    timeline = api.get(f"/api/organization/policies/{policy_id}/timeline", headers=admin)
    assert timeline.status_code == 200, timeline.text
    assert set(timeline.json()) == {"policy", "employees", "merchants", "timeline"}
    approved = api.post(
        f"/api/organization/policies/{policy_id}/approve",
        json={"comments": "Within quarterly budget"},
        headers=admin,
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["allocationReference"].startswith("ALLOC-")
    policies = api.get("/api/organization/policies", headers=admin).json()["policies"]
    assert policies[0]["status"] == "approved"
    assert policies[0]["approved_amount_paise"] == 2500000
    assert policies[0]["allocation_reference"] == approved.json()["allocationReference"]

    renewal = api.post(
        "/api/organization/subscription/renewal-requests",
        json={
            "requestedPlan": "Enterprise Plus",
            "durationMonths": 12,
            "notes": "Please upgrade our seat count",
        },
        headers=admin,
    )
    assert renewal.status_code == 200, renewal.text
    request_id = renewal.json()["requestId"]
    subscription = api.get("/api/organization/subscription", headers=admin)
    assert subscription.status_code == 200, subscription.text
    subscription_body = subscription.json()
    assert subscription_body["renewalRequests"][0]["id"] == request_id
    assert subscription_body["renewalRequests"][0]["duration_months"] == 12
    assert subscription_body["usage"]["currentEmployees"] >= 1

    audit_report = api.get("/api/organization/reports?type=audit", headers=admin)
    assert audit_report.status_code == 200, audit_report.text
    assert audit_report.json()["reportType"] == "audit"
    actions = {row["action"] for row in audit_report.json()["records"]}
    for action in (
        "org.profile_updated",
        "org.finance_user_created",
        "org.finance_user_updated",
        "org.policy_submitted",
        "org.policy_approved",
        "org.renewal_requested",
    ):
        assert action in actions
    policy_report = api.get("/api/organization/reports?type=policies", headers=admin).json()
    assert policy_report["records"][0]["policy_name"] == "Office supplies"
