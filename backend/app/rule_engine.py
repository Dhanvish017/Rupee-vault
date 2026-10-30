"""Simulated-funds policy rule engine.

Evaluates WHO / WHERE / WHEN / LIMITS / TRIGGER / FUNDS against trusted DB state.
Amounts are tracked in integer paise. Never trust client-supplied identity,
allocation, merchant category, or receiving account.
"""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.expiry import is_allocation_expired
from app.merchant_registry import merchant_is_payable
from app.models import Merchant, Organization, Policy, PolicyEventCompletion, Token, User

EVENT_TYPES = frozenset({"Milestone", "Invoice", "Service Delivery", "Approval"})
WEEKDAY_NAMES = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


@dataclass
class RuleCheck:
    rule: str
    passed: bool
    code: str
    message: str


@dataclass
class Contribution:
    token_uid: str
    policy_id: int
    amount_paise: int
    amount_rupees: str


@dataclass
class DeviceLocation:
    latitude: float
    longitude: float
    accuracy_m: float
    captured_at: datetime
    source: str = "device"


@dataclass
class EvaluationResult:
    approved: bool
    code: str
    message: str
    amount_paise: int
    checks: list[RuleCheck] = field(default_factory=list)
    contributions: list[Contribution] = field(default_factory=list)
    evaluated_at: str = ""

    def to_dict(self) -> dict:
        return {
            "approved": self.approved,
            "code": self.code,
            "message": self.message,
            "amount_paise": self.amount_paise,
            "amount_rupees": format(Decimal(self.amount_paise) / Decimal(100), ".2f"),
            "checks": [asdict(check) for check in self.checks],
            "contributions": [asdict(item) for item in self.contributions] if self.approved else [],
            "evaluated_at": self.evaluated_at,
            "simulated": True,
        }


def rupees_to_paise(amount: Decimal | str | float) -> int:
    value = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if value <= 0:
        raise ValueError("Amount must be greater than zero.")
    return int(value * 100)


def paise_to_rupees(paise: int) -> Decimal:
    return (Decimal(paise) / Decimal(100)).quantize(Decimal("0.01"))


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


def parse_device_location(
    raw: dict | None,
    *,
    now: datetime,
    max_age_seconds: int = 120,
    max_accuracy_m: float = 100.0,
) -> tuple[DeviceLocation | None, str | None]:
    """Return (location, error_code). error_code set when payload present but invalid."""
    if not raw:
        return None, None
    try:
        lat = float(raw["latitude"])
        lng = float(raw["longitude"])
        accuracy = float(raw.get("accuracy_m", raw.get("accuracy", 9999)))
        source = str(raw.get("source") or "").strip().lower()
        captured = datetime.fromisoformat(str(raw["captured_at"]).replace("Z", "+00:00"))
        if captured.tzinfo is None:
            captured = captured.replace(tzinfo=timezone.utc)
    except (KeyError, TypeError, ValueError):
        return None, "LOCATION_INVALID"
    if source != "device":
        return None, "LOCATION_INVALID"
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None, "LOCATION_INVALID"
    if captured > now + timedelta(seconds=60):
        return None, "LOCATION_STALE"
    if (now - captured).total_seconds() > max_age_seconds:
        return None, "LOCATION_STALE"
    if accuracy > max_accuracy_m:
        return None, "LOCATION_INACCURATE"
    return DeviceLocation(lat, lng, accuracy, captured, "device"), None


def _as_utc(value: datetime | str) -> datetime:
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _beneficiary_ids(config: dict) -> set[int]:
    ids: set[int] = set()
    if config.get("beneficiary_id"):
        ids.add(int(config["beneficiary_id"]))
    for item in config.get("beneficiary_ids") or []:
        ids.add(int(item))
    return ids


def _merchant_coords(merchant: Merchant) -> tuple[float, float] | None:
    if merchant.lat in (None, "") or merchant.lng in (None, ""):
        return None
    try:
        return float(merchant.lat), float(merchant.lng)
    except (TypeError, ValueError):
        return None


def merchant_where_allowed(config: dict, merchant: Merchant) -> tuple[bool, str, str]:
    """WHERE rule: blocked wins; else explicit merchant ID OR allowed MCC."""
    blocked = {str(code) for code in (config.get("blocked_merchant_ids") or [])}
    allowed_ids = {str(code) for code in (config.get("merchant_ids") or [])}
    allowed_mcc = {str(mcc) for mcc in (config.get("allowed_mcc") or [])}
    code = merchant.merchant_code
    if code in blocked:
        return False, "MERCHANT_BLOCKED", f"Merchant {code} is explicitly blocked by this policy."
    if code in allowed_ids:
        return True, "WHERE_OK", f"Merchant {code} is explicitly allowed."
    if merchant.mcc and merchant.mcc in allowed_mcc:
        return True, "WHERE_OK", f"Merchant MCC {merchant.mcc} is permitted."
    return False, "CATEGORY_NOT_ALLOWED", (
        f"Merchant {code} is not on the allow-list and MCC {merchant.mcc or 'unknown'} is not permitted."
    )


def weekly_window_allows(config: dict, now: datetime) -> tuple[bool, str]:
    window = config.get("weekly_window")
    if not window:
        return True, "No weekly spending window configured."
    tz_name = str(window.get("timezone") or "Asia/Kolkata")
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        return False, f"Invalid IANA timezone '{tz_name}'."
    local = now.astimezone(tz)
    days = {str(day).strip().lower()[:3] for day in (window.get("days") or [])}
    start = str(window.get("start") or "00:00")
    end = str(window.get("end") or "23:59")
    if not re.fullmatch(r"\d{2}:\d{2}", start) or not re.fullmatch(r"\d{2}:\d{2}", end):
        return False, "Weekly window start/end must be HH:MM."
    start_m = int(start[:2]) * 60 + int(start[3:])
    end_m = int(end[:2]) * 60 + int(end[3:])
    now_m = local.hour * 60 + local.minute
    day = WEEKDAY_NAMES[local.weekday()]
    if not days:
        return True, "Weekly window has no day restriction."
    if start_m == end_m:
        # Full-day window on listed days.
        if day not in days:
            return False, f"Spending not allowed on {day} in {tz_name}."
        return True, f"Inside weekly window ({day} all day, {tz_name})."
    if start_m < end_m:
        # Same-day window.
        if day not in days or not (start_m <= now_m < end_m):
            return False, f"Outside weekly window {start}–{end} {tz_name}."
        return True, f"Inside weekly window {start}–{end} {tz_name}."
    # Crosses midnight: e.g. 22:00–06:00 → evening of listed day OR morning after listed day.
    prev_day = WEEKDAY_NAMES[(local.weekday() - 1) % 7]
    evening_ok = day in days and now_m >= start_m
    morning_ok = prev_day in days and now_m < end_m
    if evening_ok or morning_ok:
        return True, f"Inside overnight weekly window {start}–{end} {tz_name}."
    return False, f"Outside overnight weekly window {start}–{end} {tz_name}."


def evaluate_geofence(
    config: dict,
    merchant: Merchant,
    device: DeviceLocation | None,
    location_error: str | None,
) -> RuleCheck | None:
    fence = config.get("geofence")
    if not fence:
        return None
    required = bool(fence.get("required", False))
    radius_m = float(fence.get("radius_m") or 0)
    if radius_m <= 0:
        return RuleCheck("WHERE", False, "GEOFENCE_INVALID", "Geofence radius must be greater than zero.")
    # Prefer policy center; else merchant verified registry coordinates.
    center_lat = fence.get("latitude", fence.get("lat"))
    center_lng = fence.get("longitude", fence.get("lng"))
    if center_lat is None or center_lng is None:
        coords = _merchant_coords(merchant)
        if coords is None:
            return RuleCheck(
                "WHERE", False, "GEOFENCE_NO_MERCHANT_COORDS",
                "Geofence needs merchant registry coordinates or an explicit center.",
            )
        center_lat, center_lng = coords
    try:
        center_lat_f = float(center_lat)
        center_lng_f = float(center_lng)
    except (TypeError, ValueError):
        return RuleCheck("WHERE", False, "GEOFENCE_INVALID", "Geofence center is invalid.")

    if location_error:
        if required:
            return RuleCheck("WHERE", False, location_error, "Device location is missing or not usable for a required geofence.")
        return RuleCheck("WHERE", True, "GEOFENCE_SKIPPED", "Optional geofence skipped — device location not verifiable.")
    if device is None:
        if required:
            return RuleCheck("WHERE", False, "LOCATION_MISSING", "Required geofence needs a verifiable device location.")
        return RuleCheck("WHERE", True, "GEOFENCE_SKIPPED", "Optional geofence skipped — no device location provided.")

    distance = haversine_m(device.latitude, device.longitude, center_lat_f, center_lng_f)
    if distance <= radius_m:  # boundary inclusive
        return RuleCheck("WHERE", True, "GEOFENCE_OK", f"Device is within {radius_m:.0f} m (distance {distance:.1f} m).")
    return RuleCheck("WHERE", False, "GEOFENCE_OUTSIDE", f"Device is outside the geofence ({distance:.1f} m > {radius_m:.0f} m).")


def evaluate_policy_for_allocation(
    *,
    db: Session,
    user: User,
    policy: Policy,
    token: Token,
    merchant: Merchant,
    amount_paise: int,
    now: datetime,
    device: DeviceLocation | None,
    location_error: str | None,
) -> tuple[list[RuleCheck], str | None]:
    """Return (checks, first_fail_code). All relevant rules must pass for this allocation."""
    checks: list[RuleCheck] = []
    config = policy.config or {}

    # WHO
    if not user.is_active or user.role != "employee":
        checks.append(RuleCheck("WHO", False, "ACCOUNT_DISABLED", "Employee must be active."))
        return checks, "ACCOUNT_DISABLED"
    beneficiaries = _beneficiary_ids(config)
    if user.id not in beneficiaries:
        checks.append(RuleCheck("WHO", False, "WRONG_BENEFICIARY", "Employee is not a policy beneficiary."))
        return checks, "WRONG_BENEFICIARY"
    if token.owner_id != user.id:
        checks.append(RuleCheck("WHO", False, "WRONG_BENEFICIARY", "Allocation does not belong to this employee."))
        return checks, "WRONG_BENEFICIARY"
    if token.policy_id != policy.id:
        checks.append(RuleCheck("WHO", False, "ALLOCATION_POLICY_MISMATCH", "Allocation is not linked to this policy."))
        return checks, "ALLOCATION_POLICY_MISMATCH"
    if not merchant_is_payable(merchant) or not (merchant.receiving_account or "").strip():
        checks.append(RuleCheck("WHO", False, "MERCHANT_NOT_VERIFIED", "Merchant must be Verified with a receiving account."))
        return checks, "MERCHANT_NOT_VERIFIED"
    checks.append(RuleCheck("WHO", True, "WHO_OK", "Employee, allocation, and merchant identity checks passed."))

    # WHERE
    allowed, where_code, where_msg = merchant_where_allowed(config, merchant)
    checks.append(RuleCheck("WHERE", allowed, where_code, where_msg))
    if not allowed:
        return checks, where_code
    geo = evaluate_geofence(config, merchant, device, location_error)
    if geo is not None:
        checks.append(geo)
        if not geo.passed:
            return checks, geo.code

    # WHEN
    if policy.status != "active":
        checks.append(RuleCheck("WHEN", False, "POLICY_INACTIVE", "Policy is not active."))
        return checks, "POLICY_INACTIVE"
    valid_from = _as_utc(config.get("valid_from") or policy.created_at)
    valid_until = _as_utc(config.get("valid_until") or token.valid_until)
    if now < valid_from or now >= valid_until:
        checks.append(RuleCheck("WHEN", False, "OUTSIDE_VALIDITY", "Payment is outside the policy validity dates."))
        return checks, "OUTSIDE_VALIDITY"
    if token.status != "active" or is_allocation_expired(token, policy, now=now):
        checks.append(RuleCheck("WHEN", False, "ALLOCATION_EXPIRED", "Allocation is revoked or expired."))
        return checks, "ALLOCATION_EXPIRED"
    window_ok, window_msg = weekly_window_allows(config, now)
    checks.append(RuleCheck("WHEN", window_ok, "WHEN_OK" if window_ok else "OUTSIDE_SPENDING_HOURS", window_msg))
    if not window_ok:
        return checks, "OUTSIDE_SPENDING_HOURS"

    # LIMITS (paise)
    max_tx_rupees = Decimal(str(config.get("max_transaction") or config.get("per_payment_cap") or "0"))
    max_tx_paise = int(max_tx_rupees * 100) if max_tx_rupees > 0 else None
    total_cap_rupees = Decimal(str(config.get("total_per_employee_cap") or config.get("budget") or "0"))
    spent_rupees = Decimal(str(config.get("spent") or "0"))
    spent_paise = int(spent_rupees * 100)
    total_cap_paise = int(total_cap_rupees * 100) if total_cap_rupees > 0 else None
    if max_tx_paise is not None and amount_paise > max_tx_paise:
        checks.append(RuleCheck("LIMITS", False, "CAP_EXCEEDED", "Payment exceeds the per-payment limit."))
        return checks, "CAP_EXCEEDED"
    if total_cap_paise is not None and spent_paise + amount_paise > total_cap_paise:
        checks.append(RuleCheck("LIMITS", False, "TOTAL_LIMIT_EXCEEDED", "Payment would exceed the total-per-employee limit."))
        return checks, "TOTAL_LIMIT_EXCEEDED"
    checks.append(RuleCheck("LIMITS", True, "LIMITS_OK", "Per-payment and total limits allow this amount."))

    # TRIGGER
    required_events = [str(item) for item in (config.get("required_events") or [])]
    if config.get("events_required") or config.get("milestone_required"):
        if config.get("milestone_required") and "Milestone" not in required_events:
            required_events.append("Milestone")
    if required_events:
        if not required_events:
            checks.append(RuleCheck("TRIGGER", False, "EVENTS_REQUIRED", "At least one required event must be configured."))
            return checks, "EVENTS_REQUIRED"
        completed = {
            row.event_type
            for row in db.scalars(
                select(PolicyEventCompletion).where(PolicyEventCompletion.policy_id == policy.id)
            ).all()
        }
        missing = [event for event in required_events if event not in completed]
        if missing:
            checks.append(RuleCheck(
                "TRIGGER", False, "EVENT_INCOMPLETE",
                f"Required events not completed: {', '.join(missing)}.",
            ))
            return checks, "EVENT_INCOMPLETE"
        checks.append(RuleCheck("TRIGGER", True, "TRIGGER_OK", "All required events are completed."))
    else:
        checks.append(RuleCheck("TRIGGER", True, "TRIGGER_OK", "No trigger events required."))

    return checks, None


def plan_funding(
    *,
    db: Session,
    user: User,
    merchant: Merchant,
    amount_paise: int,
    now: datetime | None = None,
    device_location: dict | None = None,
    max_location_age_seconds: int = 120,
    max_location_accuracy_m: float = 100.0,
    token_uid: str | None = None,
) -> EvaluationResult:
    """Evaluate applicable allocations (earliest expiry first) and optionally plan contributions."""
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    evaluated_at = now.isoformat()

    org = db.get(Organization, user.organization_id) if user.organization_id else None
    if org is None or org.status != "active":
        return EvaluationResult(
            False, "ORG_SUSPENDED", "Organization is suspended; company funds cannot be spent.",
            amount_paise, [RuleCheck("WHO", False, "ORG_SUSPENDED", "Organization is not active.")],
            evaluated_at=evaluated_at,
        )

    device, loc_error = parse_device_location(
        device_location, now=now,
        max_age_seconds=max_location_age_seconds,
        max_accuracy_m=max_location_accuracy_m,
    )

    query = select(Token).where(
        Token.organization_id == user.organization_id,
        Token.owner_id == user.id,
        Token.status == "active",
    )
    if token_uid:
        query = query.where(Token.token_uid == token_uid)
    tokens = list(db.scalars(query).all())
    tokens.sort(key=lambda item: (_as_utc(item.valid_until), _as_utc(item.created_at), item.id))

    all_checks: list[RuleCheck] = []
    contributions: list[Contribution] = []
    remaining_need = amount_paise
    any_eligible = False

    for token in tokens:
        policy = db.get(Policy, token.policy_id)
        if policy is None:
            continue
        # Headroom for this allocation: remaining balance and policy total/per-payment.
        config = policy.config or {}
        remaining_paise = int(Decimal(str(token.remaining)) * 100)
        if remaining_paise <= 0:
            continue
        checks, fail = evaluate_policy_for_allocation(
            db=db, user=user, policy=policy, token=token, merchant=merchant,
            amount_paise=min(remaining_need, remaining_paise),
            now=now, device=device, location_error=loc_error,
        )
        # For multi-allocation planning, LIMITS must consider contribution size not full payment when splitting.
        # Re-evaluate with the contribution amount after computing headroom:
        max_tx = Decimal(str(config.get("max_transaction") or config.get("per_payment_cap") or "0"))
        max_tx_paise = int(max_tx * 100) if max_tx > 0 else remaining_paise
        total_cap = Decimal(str(config.get("total_per_employee_cap") or config.get("budget") or "0"))
        spent = Decimal(str(config.get("spent") or "0"))
        total_headroom = int(total_cap * 100) - int(spent * 100) if total_cap > 0 else remaining_paise
        headroom = max(0, min(remaining_paise, max_tx_paise, total_headroom if total_headroom > 0 else remaining_paise))
        if headroom <= 0:
            continue
        take = min(remaining_need, headroom)
        checks, fail = evaluate_policy_for_allocation(
            db=db, user=user, policy=policy, token=token, merchant=merchant,
            amount_paise=take, now=now, device=device, location_error=loc_error,
        )
        all_checks.extend(checks)
        if fail:
            continue
        any_eligible = True
        contributions.append(Contribution(
            token_uid=token.token_uid,
            policy_id=policy.id,
            amount_paise=take,
            amount_rupees=format(paise_to_rupees(take), ".2f"),
        ))
        remaining_need -= take
        if remaining_need <= 0:
            break

    if remaining_need > 0:
        code = "INSUFFICIENT_FUNDS" if any_eligible or tokens else "NO_ELIGIBLE_ALLOCATION"
        message = (
            "Eligible allocations cannot cover the full payment amount."
            if code == "INSUFFICIENT_FUNDS"
            else "No eligible allocation passed every policy rule for this payment."
        )
        all_checks.append(RuleCheck("FUNDS", False, code, message))
        # Prefer the most specific earlier failure if only one allocation was tried.
        first_fail = next((check.code for check in all_checks if not check.passed and check.rule != "FUNDS"), code)
        return EvaluationResult(
            False, first_fail if not any_eligible else code, message, amount_paise, all_checks,
            evaluated_at=evaluated_at,
        )

    all_checks.append(RuleCheck(
        "FUNDS", True, "FUNDS_OK",
        f"Covered by {len(contributions)} allocation contribution(s).",
    ))
    return EvaluationResult(
        True, "APPROVED", "Payment plan approved by the simulated rule engine.",
        amount_paise, all_checks, contributions, evaluated_at=evaluated_at,
    )


def normalize_policy_config(raw: dict) -> dict:
    """Normalize admin policy payload into stored config (no event completion state)."""
    config = dict(raw)
    beneficiary_ids = []
    if config.get("beneficiary_id"):
        beneficiary_ids.append(int(config["beneficiary_id"]))
    for item in config.get("beneficiary_ids") or []:
        beneficiary_ids.append(int(item))
    config["beneficiary_ids"] = sorted(set(beneficiary_ids))
    if config["beneficiary_ids"] and "beneficiary_id" not in config:
        config["beneficiary_id"] = config["beneficiary_ids"][0]
    config["merchant_ids"] = [str(code) for code in (config.get("merchant_ids") or [])]
    config["blocked_merchant_ids"] = [str(code) for code in (config.get("blocked_merchant_ids") or [])]
    config["allowed_mcc"] = [str(mcc) for mcc in (config.get("allowed_mcc") or [])]
    events = [str(item) for item in (config.get("required_events") or [])]
    unknown = [item for item in events if item not in EVENT_TYPES]
    if unknown:
        raise ValueError(f"Unknown event types: {', '.join(unknown)}")
    if config.get("events_required") and not events:
        raise ValueError("When events are required, list at least one event type.")
    config["required_events"] = events
    # Strip any client-supplied completion state.
    config.pop("event_completions", None)
    config.pop("completed_events", None)
    return config


VPA_PATTERN = re.compile(r"^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$")


def validate_vpa(vpa: str | None) -> str | None:
    if vpa is None or not str(vpa).strip():
        return None
    text = str(vpa).strip().lower()
    if not VPA_PATTERN.fullmatch(text):
        raise ValueError("UPI VPA format is invalid.")
    return text


def validate_pin_code(pin: str | None) -> str | None:
    if pin is None or not str(pin).strip():
        return None
    text = str(pin).strip()
    if not re.fullmatch(r"\d{6}", text):
        raise ValueError("Postal PIN must be exactly six digits.")
    return text


def validate_lat_lng(lat: Any, lng: Any) -> tuple[str | None, str | None]:
    if lat in (None, "") and lng in (None, ""):
        return None, None
    if lat in (None, "") or lng in (None, ""):
        raise ValueError("Latitude and longitude must be supplied together.")
    lat_f = float(lat)
    lng_f = float(lng)
    if not (-90 <= lat_f <= 90 and -180 <= lng_f <= 180):
        raise ValueError("Coordinates must be valid WGS84 latitude/longitude.")
    return str(lat_f), str(lng_f)
