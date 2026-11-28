from app.models import Organization, PlatformSetting, User
from app.security import hash_password

from test_api import login, setup_data


def test_superadmin_dashboard_stats_uses_real_data(client):
    http, Session = client
    setup_data(Session)
    db = Session()
    db.add(User(
        email="dashboard-superadmin@test.local",
        full_name="Dashboard Super Admin",
        password_hash=hash_password("testing-password-123"),
        role="super_admin",
    ))
    db.add(Organization(name="Pending Org", status="under_review", plan="Growth"))
    db.add(PlatformSetting(key="superadmin_dashboard_probe", value={"seen": True}))
    db.commit()
    db.close()

    headers = login(http, "dashboard-superadmin@test.local")
    response = http.get("/api/superadmin/dashboard-stats", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["metrics"]["totalOrganizations"] == 2
    assert body["metrics"]["activeOrganizations"] == 1
    assert body["metrics"]["suspendedOrganizations"] == 0
    assert body["metrics"]["totalRegisteredUsers"] == 6
    assert body["metrics"]["totalTransactions"] == 2
    assert body["charts"]["onboardingTrends"]
    assert body["charts"]["transactionTrends"]
    assert body["pendingOnboarding"][0]["name"] == "Pending Org"

    forbidden = http.get("/api/superadmin/dashboard-stats", headers=login(http, "orgadmin@test.local"))
    assert forbidden.status_code == 403

    reports = http.get("/api/admin/platform-stats", headers=headers)
    assert reports.status_code == 200, reports.text
    report_body = reports.json()
    assert report_body["totalCompanies"] == 2
    assert report_body["totalTransactions"] == 2
    assert report_body["totalFundsPaise"] == 4000000
    assert len(report_body["companies"]) == 2
