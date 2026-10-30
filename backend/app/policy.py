from datetime import datetime, timezone
from decimal import Decimal


def evaluate_payment(policy: dict, request: dict, token: dict) -> str | None:
    """Return the first human-readable rejection reason, or None when allowed."""
    now = request.get("now") or datetime.now(timezone.utc)
    token_valid_until = token["valid_until"]
    if token_valid_until.tzinfo is None:
        token_valid_until = token_valid_until.replace(tzinfo=timezone.utc)
    if request["beneficiary_id"] != policy["beneficiary_id"]:
        return "Beneficiary identity is not authorized by this policy."
    if request["beneficiary_id"] != token["owner_id"]:
        return "Token is not owned by the requested beneficiary."
    if token["status"] != "active":
        return f"Token is {token['status']}."
    if now >= token_valid_until:
        return "Token has expired."
    if request["merchant_id"] not in policy["merchant_ids"]:
        return "Merchant is not on the approved list."
    if request["mcc"] not in policy["allowed_mcc"]:
        return "Merchant category is not authorized."
    if now < policy["valid_from"] or now >= policy["valid_until"]:
        return "Payment is outside the policy validity window."
    amount = Decimal(str(request["amount"]))
    if amount <= 0:
        return "Payment amount must be greater than zero."
    if amount > Decimal(str(policy["max_transaction"])):
        return "Payment exceeds the per-transaction limit."
    if amount > Decimal(str(policy["budget_remaining"])):
        return "Payment exceeds the remaining policy budget."
    if amount > Decimal(str(token["remaining"])):
        return "Payment exceeds the remaining token balance."
    if policy.get("milestone_required") and not request.get("milestone_approved"):
        return "Required milestone has not been approved."
    return None
