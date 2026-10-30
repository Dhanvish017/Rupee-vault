from datetime import datetime, timedelta, timezone
from io import BytesIO

from app.models import Organization, PlatformSetting, Policy, User
from app.security import create_access_token, hash_password


def _setup(Session):
    db = Session()
    org = Organization(name="Insurance Test Org")
    db.add(org)
    db.flush()
    db.add(PlatformSetting(key="treasury_balance", value={"value": "100000.00"}))
    admin = User(
        email="ins-admin@test.local",
        full_name="Ins Admin",
        password_hash=hash_password("testing-password-123"),
        role="org_admin",
        organization_id=org.id,
    )
    employee = User(
        email="ins-employee@test.local",
        full_name="Ins Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
    )
    other = User(
        email="ins-other@test.local",
        full_name="Other Employee",
        password_hash=hash_password("testing-password-123"),
        role="employee",
        organization_id=org.id,
    )
    db.add_all([admin, employee, other])
    db.flush()
    db.add(
        Policy(
            organization_id=org.id,
            name="Placeholder Travel",
            status="active",
            config={"beneficiary_id": employee.id, "budget": "1.00", "budget_remaining": "1.00"},
        )
    )
    db.commit()
    ids = {"org": org.id, "admin": admin.id, "employee": employee.id, "other": other.id}
    db.close()
    return ids


def test_insurance_assignment_isolation_support_and_documents(client):
    http, Session = client
    ids = _setup(Session)

    db = Session()
    admin = db.get(User, ids["admin"])
    employee = db.get(User, ids["employee"])
    other = db.get(User, ids["other"])
    admin_headers = {"Authorization": f"Bearer {create_access_token(admin)}"}
    employee_headers = {"Authorization": f"Bearer {create_access_token(employee)}"}
    other_headers = {"Authorization": f"Bearer {create_access_token(other)}"}
    db.close()

    now = datetime.now(timezone.utc)
    created = http.post(
        "/api/insurance/policies",
        headers=admin_headers,
        json={
            "employee_id": ids["employee"],
            "insurance_type": "health",
            "insurer": "Simulated Health Co",
            "policy_name": "Demo Health",
            "policy_number": "SIM-H-9001",
            "coverage_amount": "250000.00",
            "premium": "1200.00",
            "start_date": (now - timedelta(days=10)).isoformat(),
            "expiry_date": (now + timedelta(days=20)).isoformat(),
            "status": "active",
            "nominee_name": "Nominee One",
            "nominee_relation": "Parent",
            "nominee_contact": "nominee@test.local",
            "insurer_contact": "desk@simulated.local",
            "claims_url": "https://example.com/claims",
            "claims_instructions": "Use the official insurer portal. Internal tickets are not insurer claims.",
            "renewal_reminder_days": 30,
        },
    )
    assert created.status_code == 200, created.text
    policy = created.json()
    assert policy["simulated"] is True
    assert policy["display_status"] == "Expiring Soon"
    assert policy["policy_number"] == "SIM-H-9001"
    policy_id = policy["id"]

    mine = http.get("/api/insurance/policies", headers=employee_headers)
    assert mine.status_code == 200
    assert len(mine.json()) == 1
    assert mine.json()[0]["id"] == policy_id

    other_list = http.get("/api/insurance/policies", headers=other_headers)
    assert other_list.status_code == 200
    assert other_list.json() == []

    forbidden = http.get(f"/api/insurance/policies/{policy_id}", headers=other_headers)
    assert forbidden.status_code == 403

    upload = http.post(
        f"/api/insurance/policies/{policy_id}/documents",
        headers=admin_headers,
        files={"file": ("policy.pdf", BytesIO(b"%PDF-1.4 demo"), "application/pdf")},
    )
    assert upload.status_code == 200, upload.text
    doc_id = upload.json()["id"]

    download = http.get(
        f"/api/insurance/policies/{policy_id}/documents/{doc_id}",
        headers=employee_headers,
    )
    assert download.status_code == 200
    assert download.content.startswith(b"%PDF")

    blocked_download = http.get(
        f"/api/insurance/policies/{policy_id}/documents/{doc_id}",
        headers=other_headers,
    )
    assert blocked_download.status_code == 403

    support = http.post(
        "/api/insurance/claim-support",
        headers=employee_headers,
        json={
            "policy_id": policy_id,
            "claim_type": "Document help",
            "incident_date": now.isoformat(),
            "description": "Need help finding my policy schedule.",
        },
    )
    assert support.status_code == 200, support.text
    body = support.json()
    assert body["is_internal_support"] is True
    assert "not an official insurer claim" in body["disclaimer"].lower()
    support_id = body["id"]

    decided = http.patch(
        f"/api/insurance/claim-support/{support_id}",
        headers=admin_headers,
        json={"status": "under_review", "admin_notes": "Looking into it (internal only)."},
    )
    assert decided.status_code == 200
    assert decided.json()["status"] == "under_review"

    workspace = http.get("/api/workspace", headers=employee_headers)
    assert workspace.status_code == 200
    assert len(workspace.json()["insurance"]["policies"]) == 1
    assert len(workspace.json()["insurance"]["alerts"]) == 1
