"""Focused tests for the simulated rule engine and merchant registry rules."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.merchant_codes import code_from_scan, qr_payload
from app.models import Merchant, Organization, Policy, PolicyEventCompletion, Token, User
from app.rule_engine import (
    haversine_m,
    merchant_where_allowed,
    parse_device_location,
    plan_funding,
    rupees_to_paise,
    validate_pin_code,
    validate_vpa,
    weekly_window_allows,
)
from app.security import hash_password


def _org_user_merchant(db):
    org = Organization(name="Rule Engine Org")
    db.add(org)
    db.flush()
    employee = User(
        email="rule-emp@test.local",
        full_name="Rule Employee",
        role="employee",
        organization_id=org.id,
        password_hash=hash_password("testing-password-123"),
        is_active=True,
    )
    db.add(employee)
    db.flush()
    merchant = Merchant(
        organization_id=org.id,
        merchant_code="HTL-RULE-1",
        name="Rule Hotel",
        category="hotels",
        mcc="7011",
        city="Bengaluru",
        pin_code="560001",
        upi_vpa="rulehotel@upi",
        receiving_account="merchant-recv:1:HTL-RULE-1",
        verification_status="VERIFIED",
        company_approval="APPROVED",
        is_active=True,
        verified=True,
        lat="12.9716",
        lng="77.5946",
    )
    db.add(merchant)
    db.flush()
    return org, employee, merchant


def test_paise_and_haversine_boundary():
    assert rupees_to_paise("10.50") == 1050
    # Exact radius boundary is inside.
    distance = haversine_m(12.9716, 77.5946, 12.9716, 77.5946)
    assert distance == 0.0


def test_where_blocked_beats_allowed_mcc():
    merchant = Merchant(
        merchant_code="X", name="X", mcc="7011", category="hotels",
        organization_id=1, verification_status="VERIFIED", company_approval="APPROVED",
        is_active=True, verified=True, receiving_account="recv",
    )
    ok, code, _ = merchant_where_allowed(
        {"merchant_ids": [], "allowed_mcc": ["7011"], "blocked_merchant_ids": ["X"]},
        merchant,
    )
    assert ok is False and code == "MERCHANT_BLOCKED"
    ok, code, _ = merchant_where_allowed(
        {"merchant_ids": ["X"], "allowed_mcc": [], "blocked_merchant_ids": []},
        merchant,
    )
    assert ok is True


def test_weekly_window_overnight():
    now = datetime(2026, 10, 28, 23, 30, tzinfo=timezone.utc)  # Wed evening IST ~05:00 next? 
    # Use fixed local: Asia/Kolkata Wed 23:30
    local = datetime(2026, 10, 29, 18, 0, tzinfo=timezone.utc)  # Thu 23:30 IST
    # Simpler: construct now that is Wed 23:30 IST
    from zoneinfo import ZoneInfo
    wed_evening = datetime(2026, 10, 28, 23, 30, tzinfo=ZoneInfo("Asia/Kolkata")).astimezone(timezone.utc)
    ok, _ = weekly_window_allows(
        {"weekly_window": {"timezone": "Asia/Kolkata", "days": ["wed"], "start": "22:00", "end": "06:00"}},
        wed_evening,
    )
    assert ok is True
    thu_morning = datetime(2026, 10, 29, 5, 0, tzinfo=ZoneInfo("Asia/Kolkata")).astimezone(timezone.utc)
    ok, _ = weekly_window_allows(
        {"weekly_window": {"timezone": "Asia/Kolkata", "days": ["wed"], "start": "22:00", "end": "06:00"}},
        thu_morning,
    )
    assert ok is True
    thu_noon = datetime(2026, 10, 29, 12, 0, tzinfo=ZoneInfo("Asia/Kolkata")).astimezone(timezone.utc)
    ok, code_msg = weekly_window_allows(
        {"weekly_window": {"timezone": "Asia/Kolkata", "days": ["wed"], "start": "22:00", "end": "06:00"}},
        thu_noon,
    )
    assert ok is False


def test_geofence_required_missing_location(client):
    http, Session = client
    db = Session()
    org, employee, merchant = _org_user_merchant(db)
    now = datetime.now(timezone.utc)
    policy = Policy(
        organization_id=org.id,
        name="Geo Policy",
        status="active",
        config={
            "beneficiary_id": employee.id,
            "beneficiary_ids": [employee.id],
            "merchant_ids": [merchant.merchant_code],
            "allowed_mcc": ["7011"],
            "budget": "10000.00",
            "spent": "0.00",
            "max_transaction": "5000.00",
            "valid_from": (now - timedelta(days=1)).isoformat(),
            "valid_until": (now + timedelta(days=30)).isoformat(),
            "geofence": {"required": True, "radius_m": 500},
        },
    )
    db.add(policy)
    db.flush()
    token = Token(
        token_uid="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=policy.id,
        initial_amount=Decimal("10000.00"),
        remaining=Decimal("10000.00"),
        status="active",
        valid_until=now + timedelta(days=30),
    )
    db.add(token)
    db.commit()
    decision = plan_funding(
        db=db, user=employee, merchant=merchant, amount_paise=10000, token_uid=token.token_uid,
    )
    assert decision.approved is False
    assert decision.code in {"LOCATION_MISSING", "GEOFENCE_NO_MERCHANT_COORDS"} or any(
        check.code == "LOCATION_MISSING" for check in decision.checks
    )
    # Valid device location at merchant coords should pass geofence.
    captured = datetime.now(timezone.utc)
    decision2 = plan_funding(
        db=db, user=employee, merchant=merchant, amount_paise=10000, token_uid=token.token_uid,
        device_location={
            "latitude": 12.9716, "longitude": 77.5946, "accuracy_m": 10,
            "captured_at": captured.isoformat(), "source": "device",
        },
    )
    assert decision2.approved is True
    db.close()


def test_event_lock_and_unlock(client):
    http, Session = client
    db = Session()
    org, employee, merchant = _org_user_merchant(db)
    now = datetime.now(timezone.utc)
    policy = Policy(
        organization_id=org.id,
        name="Event Policy",
        status="active",
        config={
            "beneficiary_id": employee.id,
            "beneficiary_ids": [employee.id],
            "merchant_ids": [merchant.merchant_code],
            "allowed_mcc": ["7011"],
            "budget": "5000.00",
            "spent": "0.00",
            "max_transaction": "5000.00",
            "valid_from": (now - timedelta(days=1)).isoformat(),
            "valid_until": (now + timedelta(days=10)).isoformat(),
            "events_required": True,
            "required_events": ["Approval"],
        },
    )
    db.add(policy)
    db.flush()
    token = Token(
        token_uid="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        organization_id=org.id,
        owner_id=employee.id,
        policy_id=policy.id,
        initial_amount=Decimal("5000.00"),
        remaining=Decimal("5000.00"),
        status="active",
        valid_until=now + timedelta(days=10),
    )
    db.add(token)
    db.commit()
    locked = plan_funding(db=db, user=employee, merchant=merchant, amount_paise=10000, token_uid=token.token_uid)
    assert locked.approved is False
    assert any(check.code == "EVENT_INCOMPLETE" for check in locked.checks)
    db.add(PolicyEventCompletion(
        organization_id=org.id, policy_id=policy.id, event_type="Approval",
        completed_by_id=employee.id, source="test", evidence_ref="ev-1",
    ))
    db.commit()
    unlocked = plan_funding(db=db, user=employee, merchant=merchant, amount_paise=10000, token_uid=token.token_uid)
    assert unlocked.approved is True
    db.close()


def test_merchant_validation_and_signed_qr():
    assert validate_pin_code("560001") == "560001"
    try:
        validate_pin_code("56001")
        assert False
    except ValueError:
        pass
    assert validate_vpa("shop@oksbi") == "shop@oksbi"
    payload = qr_payload("HTL-RULE-1")
    assert code_from_scan(payload) == "HTL-RULE-1"
    try:
        code_from_scan(payload[:-1] + ("0" if payload[-1] != "0" else "1"))
        assert False
    except ValueError:
        pass


def test_device_location_stale_and_future():
    now = datetime.now(timezone.utc)
    loc, err = parse_device_location({
        "latitude": 12.0, "longitude": 77.0, "accuracy_m": 5,
        "captured_at": (now - timedelta(seconds=500)).isoformat(), "source": "device",
    }, now=now, max_age_seconds=120)
    assert loc is None and err == "LOCATION_STALE"
    loc, err = parse_device_location({
        "latitude": 12.0, "longitude": 77.0, "accuracy_m": 5,
        "captured_at": (now + timedelta(seconds=120)).isoformat(), "source": "device",
    }, now=now)
    assert loc is None and err == "LOCATION_STALE"


def test_idempotent_merchant_registration_and_evaluate_api(client):
    from tests.test_api import captcha_fields, login, setup_data

    http, Session = client
    setup_data(Session)
    headers = login(http, "orgadmin@test.local")
    body = {
        "merchant_code": "LDG-RULE-99",
        "name": "Rule Lodge",
        "category": "lodges",
        "mcc": "7011",
        "city": "Bengaluru",
        "pin_code": "560002",
        "upi_vpa": "rulelodge@upi",
        "idempotency_key": "reg-key-1",
    }
    first = http.post("/api/merchants", headers=headers, json=body)
    assert first.status_code == 200, first.text
    second = http.post("/api/merchants", headers=headers, json=body)
    assert second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
    # Duplicate VPA rejected
    clash = http.post("/api/merchants", headers=headers, json={**body, "merchant_code": "LDG-RULE-98", "idempotency_key": "reg-key-2"})
    assert clash.status_code == 409
