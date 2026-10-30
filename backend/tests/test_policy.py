from datetime import datetime, timedelta, timezone

from app.policy import evaluate_payment


def inputs():
    now = datetime.now(timezone.utc)
    policy = {
        "beneficiary_id": 4,
        "merchant_ids": ["AIR-01"],
        "allowed_mcc": ["4511"],
        "valid_from": now - timedelta(days=1),
        "valid_until": now + timedelta(days=1),
        "max_transaction": "15000",
        "budget_remaining": "30000",
    }
    request = {
        "beneficiary_id": 4,
        "merchant_id": "AIR-01",
        "mcc": "4511",
        "amount": "2500",
        "milestone_approved": False,
        "now": now,
    }
    token = {"owner_id": 4, "status": "active", "remaining": "30000", "valid_until": now + timedelta(days=1)}
    return policy, request, token


def test_accepts_authorized_payment():
    policy, request, token = inputs()
    assert evaluate_payment(policy, request, token) is None


def test_rejects_unapproved_category_and_over_balance():
    policy, request, token = inputs()
    request["mcc"] = "5399"
    assert "category" in evaluate_payment(policy, request, token)
    request["mcc"] = "4511"
    policy["max_transaction"] = "50000"
    policy["budget_remaining"] = "40000"
    request["amount"] = "30001"
    assert "remaining" in evaluate_payment(policy, request, token)


def test_rejects_wrong_owner_and_expired_token():
    policy, request, token = inputs()
    token["owner_id"] = 9
    assert "owned" in evaluate_payment(policy, request, token)
    token["owner_id"] = request["beneficiary_id"]
    token["valid_until"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    assert "expired" in evaluate_payment(policy, request, token)
