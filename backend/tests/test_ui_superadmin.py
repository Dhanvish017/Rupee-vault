"""Adapters for the new React super-admin screens (additive router only)."""

import pytest
from sqlalchemy import func, select

from app.main import app
from app.models import AuditEvent, NewUiRecord, Organization, User
from app.security import hash_password, verify_password
from app.ui_superadmin import router

from test_api import login, setup_data

SUPERADMIN_EMAIL = "ui-superadmin@test.local"
VALID_CIN = "U74999MH2020PTC123456"
VALID_GSTIN = "27AAPFU0939F1ZV"


@pytest.fixture
def ui_client(client):
    http, Session = client
    # The parent integration adds this router in main.py. Tests also work before
    # that integration by registering the exported router themselves.
    if not any(getattr(route, "path", None) == "/api/superadmin/plans" for route in app.routes):
        app.include_router(router)
    setup_data(Session)
    db = Session()
    db.add(
        User(
            email=SUPERADMIN_EMAIL,
            full_name="UI Test Super Admin",
            password_hash=hash_password("testing-password-123"),
            role="super_admin",
        )
    )
    db.commit()
    db.close()
    return http, Session, login(http, SUPERADMIN_EMAIL)


def onboarding_payload(**overrides):
    payload = {
        "name": "UI Onboard Org",
        "cin": VALID_CIN,
        "gstin": VALID_GSTIN,
        "company_type": "Private Limited",
        "industry": "Information Technology",
        "address": "1 Test Street",
        "city": "Mumbai",
        "state": "Maharashtra",
        "pin_code": "400001",
        "country": "India",
        "rep_name": "Test Representative",
        "rep_designation": "Director",
        "rep_email": "rep@ui-test.local",
        "rep_phone": "9876543210",
        "admin_name": "UI Org Admin",
        "admin_email": "ui-admin@test.local",
        "admin_phone": "9876543211",
        "subscriptionPlanId": "poc",
        "billingCycle": "monthly",
        "durationMonths": 1,
        "isDraft": False,
    }
    payload.update(overrides)
    return payload


def record_by_collection(db, collection, record_id):
    return db.scalar(
        select(NewUiRecord).where(
            NewUiRecord.organization_id == 0,
            NewUiRecord.collection == collection,
            NewUiRecord.record_id == str(record_id),
        )
    )


def test_adapter_requires_auth_and_superadmin_role(ui_client):
    http, _Session, _headers = ui_client

    assert http.get("/api/superadmin/plans").status_code == 401
    assert http.post("/api/superadmin/organizations", json=onboarding_payload()).status_code == 401
    assert http.post("/api/admin/companies", json={"name": "No Auth Co"}).status_code == 401

    org_admin_headers = login(http, "orgadmin@test.local")
    for path in (
        "/api/superadmin/plans",
        "/api/superadmin/organizations",
        "/api/superadmin/admins",
        "/api/superadmin/audit",
    ):
        assert http.get(path, headers=org_admin_headers).status_code == 403, path
    forbidden_post = http.post(
        "/api/superadmin/plans",
        headers=org_admin_headers,
        json={"code": "X", "name": "Not allowed"},
    )
    assert forbidden_post.status_code == 403


def test_plans_get_seeds_defaults_and_supports_create_update(ui_client):
    http, Session, headers = ui_client

    listed = http.get("/api/superadmin/plans", headers=headers)
    assert listed.status_code == 200, listed.text
    plans = listed.json()["plans"]
    assert {plan["code"] for plan in plans} == {"PoC", "Starter", "Enterprise"}
    assert all(isinstance(plan["id"], str) for plan in plans)
    assert all(isinstance(plan["monthly_price_paise"], int) for plan in plans)
    assert all(isinstance(plan["annual_price_paise"], int) for plan in plans)

    created = http.post(
        "/api/superadmin/plans",
        headers=headers,
        json={
            "id": "test-plan",
            "code": "TEST",
            "name": "Test Plan",
            "description": "Adapter test plan",
            "monthly_price_paise": 12300,
            "annual_price_paise": 123000,
            "duration_months": 3,
            "max_users": 10,
            "max_transaction_limit_paise": 5000000,
            "features": ["core_wallet"],
            "grace_period_days": 5,
            "status": "active",
        },
    )
    assert created.status_code == 200, created.text
    assert created.json()["ok"] is True
    assert created.json()["plan"]["id"] == "test-plan"

    updated = http.put(
        "/api/superadmin/plans/test-plan",
        headers=headers,
        json={"name": "Test Plan Updated", "monthly_price_paise": 22200, "status": "inactive"},
    )
    assert updated.status_code == 200, updated.text
    plan = updated.json()["plan"]
    assert plan["name"] == "Test Plan Updated"
    assert plan["monthly_price_paise"] == 22200
    assert plan["status"] == "inactive"
    assert plan["annual_price_paise"] == 123000

    missing = http.put("/api/superadmin/plans/not-there", headers=headers, json={"name": "x"})
    assert missing.status_code == 404

    db = Session()
    try:
        actions = set(db.scalars(select(AuditEvent.action)).all())
    finally:
        db.close()
    assert "subscription_plan.seeded" in actions
    assert "subscription_plan.created" in actions
    assert "subscription_plan.updated" in actions


def test_onboarding_creates_org_admin_subscription_and_details(ui_client):
    http, Session, headers = ui_client

    response = http.post("/api/superadmin/organizations", headers=headers, json=onboarding_payload())
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ok"] is True
    assert body["tempPassword"]
    assert body["adminUserId"]
    org_id = body["organization"]["id"]
    assert org_id.isdigit()
    assert body["organization"]["cin"] == VALID_CIN
    assert body["organization"]["gstin"] == VALID_GSTIN
    assert body["organization"]["company_type"] == "Private Limited"
    assert "password_hash" not in body["organization"]

    db = Session()
    try:
        org = db.get(Organization, int(org_id))
        admin = db.scalar(select(User).where(User.email == "ui-admin@test.local"))
        details = record_by_collection(db, "organization_details", org_id)
        subscription = record_by_collection(db, "subscriptions", org_id)
        assert org is not None and org.status == "active"
        assert admin.role == "org_admin" and admin.organization_id == int(org_id)
        assert verify_password(body["tempPassword"], admin.password_hash)
        assert admin.provisioned_password == body["tempPassword"]
        assert details.data["industry"] == "Information Technology"
        assert details.data["rep_name"] == "Test Representative"
        assert subscription.data["plan_id"] == "poc"
        assert subscription.data["status"] == "active"
    finally:
        db.close()

    listing = http.get(
        "/api/superadmin/organizations?status=active&search=UI%20Onboard&page=1&limit=10",
        headers=headers,
    )
    assert listing.status_code == 200, listing.text
    listed = listing.json()
    assert listed["total"] == 1
    assert listed["page"] == 1 and listed["limit"] == 10
    row = listed["organizations"][0]
    assert row["id"] == org_id
    assert row["user_count"] == 1
    assert row["admin_password"] == body["tempPassword"]
    assert row["subscription"]["plan_name"] == "Proof of Concept"
    assert isinstance(row["subscription"]["grace_period_days"], int)

    details_response = http.get(f"/api/superadmin/organizations/{org_id}", headers=headers)
    assert details_response.status_code == 200, details_response.text
    detail = details_response.json()
    assert detail["ok"] is True
    assert detail["admin"]["id"] == body["adminUserId"]
    assert [user["email"] for user in detail["users"]] == ["ui-admin@test.local"]
    assert detail["subscription"]["plan_id"] == "poc"
    assert isinstance(detail["transactions"], list)
    assert any(entry["action"] == "organization.created" for entry in detail["audits"])

    validation = http.post(
        "/api/superadmin/validate-identifiers",
        headers=headers,
        json={"cin": VALID_CIN, "gstin": VALID_GSTIN},
    )
    assert validation.status_code == 200, validation.text
    assert validation.json()["cin"]["duplicate"] is True
    assert validation.json()["gstin"]["duplicate"] is True
    invalid = http.post(
        "/api/superadmin/validate-identifiers",
        headers=headers,
        json={"cin": "bad-cin", "gstin": "bad-gstin"},
    )
    assert invalid.status_code == 200
    assert invalid.json()["cin"]["valid"] is False
    assert invalid.json()["gstin"]["valid"] is False


def test_org_list_status_change_and_update_are_audited(ui_client):
    http, Session, headers = ui_client

    created = http.post(
        "/api/superadmin/organizations",
        headers=headers,
        json=onboarding_payload(
            name="Status Change Org",
            cin="U74999MH2021PTC654321",
            gstin="27AAPFU0939F1ZW",
            admin_email="status-admin@test.local",
            initialPassword="explicit-password-123",
        ),
    )
    assert created.status_code == 200, created.text
    assert created.json()["tempPassword"] is None
    org_id = created.json()["organization"]["id"]

    active = http.get("/api/superadmin/organizations?status=active&search=Status%20Change", headers=headers)
    assert active.json()["total"] == 1

    changed = http.post(
        f"/api/superadmin/organizations/{org_id}/status",
        headers=headers,
        json={
            "status": "suspended",
            "remarks": "Compliance review",
            "suspensionReason": "Pending documentation",
        },
    )
    assert changed.status_code == 200, changed.text
    assert changed.json() == {"ok": True, "status": "suspended"}

    suspended = http.get("/api/superadmin/organizations?status=suspended", headers=headers)
    assert suspended.json()["total"] == 1
    row = suspended.json()["organizations"][0]
    assert row["internal_remarks"] == "Compliance review"
    assert row["suspension_reason"] == "Pending documentation"

    updated = http.put(
        f"/api/superadmin/organizations/{org_id}",
        headers=headers,
        json={"city": "Pune", "internal_remarks": "Re Reviewed", "status": "approved"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["organization"]["city"] == "Pune"
    assert updated.json()["organization"]["status"] == "approved"

    audits = http.get(
        "/api/superadmin/audit?action=organization.status_changed&limit=20", headers=headers
    )
    assert audits.status_code == 200, audits.text
    actions = [entry["action"] for entry in audits.json()["logs"]]
    assert "organization.status_changed" in actions

    db = Session()
    try:
        assert db.get(Organization, int(org_id)).status == "approved"
        actions = set(db.scalars(select(AuditEvent.action)).all())
    finally:
        db.close()
    assert "subscription.status_changed" in actions
    assert "organization.updated" in actions

    missing = http.get("/api/superadmin/organizations/999999", headers=headers)
    assert missing.status_code == 404


def test_admins_list_reset_password_and_toggle_status(ui_client):
    http, Session, headers = ui_client

    listed = http.get("/api/superadmin/admins", headers=headers)
    assert listed.status_code == 200, listed.text
    admins = listed.json()["admins"]
    entry = next(admin for admin in admins if admin["email"] == "orgadmin@test.local")
    assert entry["name"] == "Test Organization Admin"
    assert entry["role"] == "org_admin"
    assert entry["status"] == "active"
    assert entry["company_id"].isdigit()
    assert entry["company_name"] == "API Test Org"
    assert entry["email_verified_at"] is None
    assert "password_hash" not in entry

    reset = http.post(f"/api/superadmin/admins/{entry['id']}/reset-password", headers=headers)
    assert reset.status_code == 200, reset.text
    temporary_password = reset.json()["temporaryPassword"]
    assert len(temporary_password) >= 10

    db = Session()
    try:
        admin = db.get(User, int(entry["id"]))
        assert verify_password(temporary_password, admin.password_hash)
        assert admin.provisioned_password == temporary_password
    finally:
        db.close()

    toggled = http.post(
        f"/api/superadmin/admins/{entry['id']}/toggle-status",
        headers=headers,
        json={"status": "disabled"},
    )
    assert toggled.status_code == 200, toggled.text
    assert toggled.json() == {"ok": True, "status": "disabled"}
    after = http.get("/api/superadmin/admins", headers=headers).json()["admins"]
    assert next(item for item in after if item["id"] == entry["id"])["status"] == "disabled"

    db = Session()
    try:
        assert db.get(User, int(entry["id"])).is_active is False
        actions = set(db.scalars(select(AuditEvent.action)).all())
    finally:
        db.close()
    assert "admin.password_reset" in actions
    assert "admin.status_changed" in actions

    assert http.post("/api/superadmin/admins/999999/reset-password", headers=headers).status_code == 404


def test_audit_list_and_authenticated_csv_export(ui_client):
    http, Session, headers = ui_client

    created = http.post(
        "/api/superadmin/plans",
        headers=headers,
        json={
            "id": "audit-plan",
            "code": "AUDIT",
            "name": "Audit Plan",
            "monthly_price_paise": 100,
        },
    )
    assert created.status_code == 200, created.text

    logs = http.get("/api/superadmin/audit?action=subscription_plan&limit=50", headers=headers)
    assert logs.status_code == 200, logs.text
    rows = logs.json()["logs"]
    assert any(row["action"] == "subscription_plan.created" for row in rows)
    row = rows[0]
    assert set(row) >= {
        "id",
        "company_id",
        "user_id",
        "action",
        "entity_type",
        "entity_id",
        "before_json",
        "after_json",
        "ip",
        "user_agent",
        "created_at",
    }
    assert isinstance(row["id"], str)

    searched = http.get("/api/superadmin/audit?search=AUDIT&limit=50", headers=headers)
    assert searched.status_code == 200
    assert any("AUDIT" in (entry["after_json"] or "") for entry in searched.json()["logs"])

    csv_response = http.get("/api/superadmin/audit/export?action=subscription_plan&limit=50", headers=headers)
    assert csv_response.status_code == 200, csv_response.text
    assert "text/csv" in csv_response.headers["content-type"]
    assert "attachment; filename=" in csv_response.headers["content-disposition"]
    assert "action" in csv_response.text
    assert "subscription_plan.created" in csv_response.text

    assert http.get("/api/superadmin/audit/export").status_code == 401

    db = Session()
    try:
        total = db.scalar(select(func.count()).select_from(AuditEvent))
    finally:
        db.close()
    assert total >= 1


def test_admin_companies_simple_creation(ui_client):
    http, Session, headers = ui_client

    response = http.post("/api/admin/companies", headers=headers, json={"name": "Quick Add Co"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ok"] is True
    assert body["organization"]["id"].isdigit()
    assert body["organization"]["name"] == "Quick Add Co"
    assert body["organization"]["status"] == "active"

    db = Session()
    try:
        org = db.scalar(select(Organization).where(Organization.name == "Quick Add Co"))
        assert org is not None
        assert record_by_collection(db, "subscriptions", org.id) is not None
        assert "organization.created" in set(db.scalars(select(AuditEvent.action)).all())
    finally:
        db.close()

    duplicate = http.post("/api/admin/companies", headers=headers, json={"name": "Quick Add Co"})
    assert duplicate.status_code == 409
