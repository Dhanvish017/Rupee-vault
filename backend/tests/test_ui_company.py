"""Tests for the new UI's company-data and maker-checker adapters."""

from test_api import login, setup_data


def test_company_snapshot_and_persistence_are_org_scoped_and_role_checked(client):
    http, Session = client
    setup_data(Session)
    finance = login(http, "finance@test.local")
    admin = login(http, "orgadmin@test.local")
    employee = login(http, "employee@test.local")

    snapshot = http.get("/api/company/data", headers=finance)
    assert snapshot.status_code == 200, snapshot.text
    body = snapshot.json()
    assert body["companyName"] == "API Test Org"
    for key in ("billers", "vendors", "properties", "employees", "subscriptions", "payments"):
        assert isinstance(body[key], list)
    assert isinstance(body["budgets"], dict)

    saved = http.put(
        "/api/company/data/billers/biller-1",
        json={"record": {"id": "biller-1", "name": "Airtel", "serviceId": "internet", "consumerNo": "123"}},
        headers=finance,
    )
    assert saved.status_code == 200, saved.text
    records = http.get("/api/company/data", headers=admin).json()["billers"]
    assert [row["id"] for row in records] == ["biller-1"]

    assert http.get("/api/company/data", headers=employee).status_code == 200
    assert http.put(
        "/api/company/data/billers/biller-2", json={"record": {"name": "Denied"}}, headers=employee
    ).status_code == 403
    assert http.delete("/api/company/data/billers/biller-1", headers=finance).status_code == 200
    assert http.get("/api/company/data", headers=finance).json()["billers"] == []


def test_import_approval_rules_payment_requests_and_org_aggregate(client):
    http, Session = client
    setup_data(Session)
    finance = login(http, "finance@test.local")
    admin = login(http, "orgadmin@test.local")

    imported = http.post(
        "/api/company/data/import",
        json={
            "profile": {"companyName": "API Test Org", "gstin": "27AABCU9603R1ZM"},
            "budgets": {"internet": 500000},
            "billers": [{"id": "b1", "name": "Airtel"}],
            "legacyPayments": [],
        },
        headers=finance,
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()["insertedCounts"]["billers"] == 1
    snapshot = http.get("/api/company/data", headers=finance).json()
    assert snapshot["budgets"]["internet"] == 500000
    assert snapshot["profile"]["gstin"] == "27AABCU9603R1ZM"

    rules = http.put(
        "/api/company/approval-rules",
        json={
            "thresholdPaise": 100000,
            "alwaysApprovalCategories": ["salary"],
            "requiredApprovers": 1,
        },
        headers=finance,
    )
    assert rules.status_code == 200, rules.text
    assert http.get("/api/company/approval-rules", headers=finance).json()["thresholdPaise"] == 100000

    payload = {
        "id": "req-1",
        "serviceId": "internet",
        "title": "Office internet",
        "lines": [{"label": "Bill", "paise": 250000}],
        "totalPaise": 250000,
        "rail": "BBPS bill",
        "meta": [],
        "ref": "internet-2026-11",
    }
    created = http.post("/api/payments/requests", json=payload, headers=finance)
    assert created.status_code == 200, created.text
    record = created.json()["record"]
    assert record["status"] == "waiting_approval"
    assert created.json()["duplicate"] is False
    assert http.post("/api/payments/requests", json=payload, headers=finance).json()["duplicate"] is True

    assert [row["id"] for row in http.get("/api/payments/requests", headers=admin).json()["records"]] == ["req-1"]
    approved = http.post("/api/payments/requests/req-1/approve", headers=admin)
    assert approved.status_code == 200, approved.text
    assert approved.json()["record"]["status"] == "approved"

    org = http.get("/api/company/my-organization", headers=finance)
    assert org.status_code == 200, org.text
    assert org.json()["stats"]["totalPayments"] == 1
    assert org.json()["organization"]["id"] != ""


def test_company_users_roles_and_authenticated_audit_csv(client):
    http, Session = client
    setup_data(Session)
    finance = login(http, "finance@test.local")
    admin = login(http, "orgadmin@test.local")

    denied = http.post(
        "/api/company/users",
        json={"email": "new.user@test.local", "password": "a-strong-password", "role": "finance"},
        headers=finance,
    )
    assert denied.status_code == 403
    created = http.post(
        "/api/company/users",
        json={"email": "new.user@test.local", "password": "a-strong-password", "role": "finance"},
        headers=admin,
    )
    assert created.status_code == 200, created.text
    assert created.json()["user"]["role"] == "finance"

    csv_response = http.get("/api/audit?format=csv&action=company.user_created", headers=admin)
    assert csv_response.status_code == 200, csv_response.text
    assert csv_response.headers["content-type"].startswith("text/csv")
    assert "company.user_created" in csv_response.text

    preflight = http.options(
        "/api/company/data/billers/x",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert preflight.status_code == 200
    assert "PUT" in preflight.headers["access-control-allow-methods"]
    assert "DELETE" in preflight.headers["access-control-allow-methods"]
