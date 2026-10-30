"""Merchant registry helpers — payable rules and safe serialization."""

from __future__ import annotations

from app.merchant_codes import CATEGORY_LABEL, catalog_entry, merchant_category
from app.models import Merchant


def merchant_is_payable(merchant: Merchant) -> bool:
    """Verified + company-approved + active + has a receiving account. Simulation only."""
    ensure_receiving_account(merchant)
    return bool(
        merchant.is_active
        and merchant.company_approval == "APPROVED"
        and merchant.verification_status == "VERIFIED"
        and merchant.verified
        and (merchant.receiving_account or "").strip()
    )


def ensure_receiving_account(merchant: Merchant) -> None:
    if not (merchant.receiving_account or "").strip():
        merchant.receiving_account = f"merchant-recv:{merchant.organization_id}:{merchant.merchant_code}"


def apply_catalog_defaults(merchant: Merchant, item: dict) -> None:
    merchant.name = str(item["name"])
    merchant.mcc = str(item.get("mcc") or "")
    merchant.category = str(item.get("category") or "other")
    merchant.city = item.get("city")
    merchant.address = item.get("address")
    merchant.payment_provider = item.get("payment_provider")
    merchant.data_source = item.get("data_source") or "demo_seed"
    merchant.mcc_channel_verified = False
    # Never invent a provider MID.
    if not merchant.provider_merchant_id:
        merchant.provider_merchant_id = None
    if item.get("lat") is not None:
        merchant.lat = str(item["lat"])
    if item.get("lng") is not None:
        merchant.lng = str(item["lng"])
    ensure_receiving_account(merchant)


def serialize_merchant(merchant: Merchant) -> dict:
    entry = catalog_entry(merchant.merchant_code)
    location = None
    if entry and entry.get("location"):
        location = str(entry["location"])
    elif merchant.city:
        location = merchant.city
    lat = float(merchant.lat) if merchant.lat not in (None, "") else (entry.get("lat") if entry else None)
    lng = float(merchant.lng) if merchant.lng not in (None, "") else (entry.get("lng") if entry else None)
    payable = merchant_is_payable(merchant)
    return {
        "id": merchant.id,
        "code": merchant.merchant_code,
        "merchant_code": merchant.merchant_code,
        "provider_merchant_id": merchant.provider_merchant_id,  # null until a real MID exists
        "name": merchant.name,
        "mcc": merchant.mcc or None,
        "mcc_channel_verified": bool(merchant.mcc_channel_verified),
        "mcc_note": (
            "Reference MCC only — not verified for a payment channel"
            if merchant.mcc and not merchant.mcc_channel_verified
            else ("MCC unknown" if not merchant.mcc else "MCC channel-verified")
        ),
        "category": merchant.category,
        "category_label": CATEGORY_LABEL.get(merchant.category, merchant_category(merchant.mcc, merchant.merchant_code)),
        "city": merchant.city,
        "address": merchant.address,
        "location": location or merchant.city or "Other",
        "payment_provider": merchant.payment_provider,
        "data_source": merchant.data_source,
        "verification_status": merchant.verification_status,
        "company_approval": merchant.company_approval,
        "is_active": bool(merchant.is_active),
        "verified": bool(merchant.verified),
        "payable": payable,
        "status": "Verified" if payable else (
            "Suspended" if merchant.company_approval == "SUSPENDED" else
            "Declined" if merchant.company_approval == "DECLINED" else
            "Pending" if merchant.verification_status == "PENDING_VERIFICATION" or merchant.company_approval == "PENDING" else
            "Inactive"
        ),
        "lat": lat,
        "lng": lng,
        "pin_code": merchant.pin_code,
        "upi_vpa": merchant.upi_vpa,
        "receiving_account": merchant.receiving_account if payable else None,
        "verified_at": merchant.verified_at.isoformat() if merchant.verified_at else None,
        "simulated": True,
    }


def serialize_merchant_public(merchant: Merchant) -> dict:
    """Employee-facing subset — never includes password hashes or secrets."""
    row = serialize_merchant(merchant)
    return {
        "id": row["id"],
        "code": row["code"],
        "name": row["name"],
        "mcc": row["mcc"],
        "category": row["category"],
        "category_label": row["category_label"],
        "city": row["city"],
        "pin_code": row.get("pin_code"),
        "status": row["status"],
        "payable": row["payable"],
        "lat": row["lat"],
        "lng": row["lng"],
        "simulated": True,
    }
