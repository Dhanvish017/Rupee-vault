from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.config import get_settings
from app.database import SessionLocal
from app.finance_services import ensure_finance_services
from app.immutable_accounts import demo_account_rows, password_for_role, sync_immutable_accounts, validate_immutable_settings
from app.ledger import append_transaction
from app.merchant_codes import DEMO_TRAVEL_CODES, OVERALL_MERCHANTS
from app.merchant_registry import apply_catalog_defaults
from app.models import InsurancePolicy, Merchant, Organization, PlatformSetting, Policy, Token, User
from app.security import hash_password


def seed_merchant_registry(db, org_id: int) -> dict:
    """Upsert Bengaluru travel merchant candidates. Never invents provider MIDs."""
    existing = {
        row.merchant_code: row
        for row in db.scalars(select(Merchant).where(Merchant.organization_id == org_id)).all()
    }
    created = 0
    updated = 0
    for item in OVERALL_MERCHANTS:
        code = item["code"]
        merchant = existing.get(code)
        bootstrap = code in DEMO_TRAVEL_CODES
        if merchant is None:
            merchant = Merchant(
                organization_id=org_id,
                merchant_code=code,
                name=item["name"],
                mcc=str(item.get("mcc") or ""),
                verified=False,
            )
            db.add(merchant)
            created += 1
        else:
            updated += 1
        apply_catalog_defaults(merchant, item)
        merchant.provider_merchant_id = None
        merchant.mcc_channel_verified = False
        if bootstrap:
            merchant.verification_status = "VERIFIED"
            merchant.company_approval = "APPROVED"
            merchant.is_active = True
            merchant.verified = True
        else:
            # Catalog candidates stay pending until an admin verifies/approves.
            if merchant.verification_status not in {"VERIFIED", "REJECTED"}:
                merchant.verification_status = "PENDING_VERIFICATION"
            if merchant.company_approval not in {"APPROVED", "SUSPENDED"}:
                merchant.company_approval = "PENDING"
                merchant.verified = False
    db.flush()
    return {"created": created, "updated": updated, "travel_codes": list(DEMO_TRAVEL_CODES)}


def _print_accounts() -> None:
    print("Accounts (immutable roles use SUPERADMIN_* / FINANCE_* from .env; others use DEMO_PASSWORD):")
    for email, _name, role in demo_account_rows():
        mark = " [immutable — edit .env only]" if role in {"super_admin", "finance"} else ""
        print(f"  {role:<12} {email}{mark}")


def reset_demo_passwords() -> None:
    """Re-apply passwords from .env (immutable accounts + DEMO_PASSWORD demos)."""
    settings = get_settings()
    if not settings.demo_password or len(settings.demo_password) < 12:
        raise RuntimeError("Set DEMO_PASSWORD to a local password of at least 12 characters first.")
    with SessionLocal() as db:
        # Sync immutable accounts only when full settings are present (skip in narrow unit tests).
        if getattr(settings, "superadmin_email", None) and getattr(settings, "finance_email", None):
            validate_immutable_settings()
            for note in sync_immutable_accounts(db):
                print(note)
        emails = [
            email for email, _name, role in (
                demo_account_rows() if getattr(settings, "superadmin_email", None) else [
                    ("orgadmin@erupeer.local", "", "org_admin"),
                    ("employee@erupeer.local", "", "employee"),
                    ("vendor@erupeer.local", "", "vendor"),
                ]
            ) if role not in {"super_admin", "finance"}
        ]
        users = db.scalars(select(User).where(User.email.in_(emails))).all()
        for user in users:
            user.password_hash = hash_password(settings.demo_password)
            user.totp_secret = None
            user.totp_enabled = False
            user.pin_hash = None
            user.provisioned_password = None
        db.commit()
        print(f"Reset passwords for {len(users)} mutable demo accounts + synced immutable accounts from .env.")
        _print_accounts()


def seed() -> None:
    settings = get_settings()
    validate_immutable_settings()
    if not settings.demo_password or len(settings.demo_password) < 12:
        raise RuntimeError("Set DEMO_PASSWORD to a local password of at least 12 characters before seeding.")
    demo_issuance = Decimal("50000.00")
    if settings.simulated_treasury_balance < demo_issuance:
        raise RuntimeError("SIMULATED_TREASURY_BALANCE must cover the ₹50,000 demo allocations.")
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        org = db.scalar(select(Organization).where(Organization.name == "Northstar Demo Organization"))
        if org is not None:
            for note in sync_immutable_accounts(db):
                print(note)
            registry = seed_merchant_registry(db, org.id)
            ensure_finance_services(db, org.id)
            travel = db.scalar(select(Policy).where(Policy.organization_id == org.id, Policy.name == "Corporate Travel Allowance"))
            if travel is not None:
                config = dict(travel.config or {})
                config["merchant_ids"] = list(DEMO_TRAVEL_CODES)
                config["allowed_mcc"] = ["4511", "7011", "4121"]
                travel.config = config
            employee = db.scalar(select(User).where(User.email == "employee@erupeer.local"))
            has_insurance = db.scalar(
                select(InsurancePolicy).where(InsurancePolicy.organization_id == org.id).limit(1)
            )
            if employee is not None and has_insurance is None:
                db.add(
                    InsurancePolicy(
                        organization_id=org.id,
                        employee_id=employee.id,
                        insurance_type="travel",
                        insurer="Simulated Bharat Travel Cover",
                        policy_name="Demo Travel Insurance",
                        policy_number="SIM-TRAVEL-1001",
                        coverage_amount=Decimal("500000.00"),
                        premium=Decimal("2499.00"),
                        start_date=now - timedelta(days=30),
                        expiry_date=now + timedelta(days=60),
                        status="active",
                        nominee_name="Demo Nominee",
                        nominee_relation="Spouse",
                        nominee_contact="nominee@erupeer.local",
                        insurer_contact="claims-desk@simulated-insurer.local · +91-1800-000-000",
                        claims_url="https://example.com/simulated-insurer/claims",
                        claims_instructions=(
                            "This is simulated insurance for the PoC. For a real claim, use the insurer's official claims link. "
                            "Internal claim-support tickets in this app are for HR help only and are not insurer approvals."
                        ),
                        renewal_reminder_days=30,
                        simulated=True,
                    )
                )
                print("Added simulated demo travel insurance for employee@erupeer.local.")
            db.commit()
            print(
                f"Merchant registry refreshed (created={registry['created']}, updated={registry['updated']}). "
                "Provider MIDs remain null; MCC values are reference-only."
            )
            print("If login fails, run `python -m app.seed --reset-passwords` to re-apply credentials from .env.")
            db.commit()
            _print_accounts()
            return
        org = Organization(name="Northstar Demo Organization")
        db.add(org)
        db.flush()
        ensure_finance_services(db, org.id)
        db.add_all(
            [
                PlatformSetting(key="treasury_label", value={"value": "Local simulated treasury"}),
                PlatformSetting(
                    key="treasury_balance",
                    value={"value": format(settings.simulated_treasury_balance - demo_issuance, ".2f")},
                ),
            ]
        )
        users = {}
        for email, name, role in demo_account_rows():
            user = User(
                email=email,
                full_name=name,
                role=role,
                organization_id=None if role == "super_admin" else org.id,
                password_hash=hash_password(password_for_role(role)),
            )
            db.add(user)
            db.flush()
            users[role] = user

        seed_merchant_registry(db, org.id)

        travel_policy = Policy(
            organization_id=org.id,
            name="Corporate Travel Allowance",
            config={
                "beneficiary_id": users["employee"].id,
                "merchant_ids": list(DEMO_TRAVEL_CODES),
                "allowed_mcc": ["4511", "7011", "4121"],
                "budget": "30000.00",
                "budget_remaining": "0.00",
                "spent": "0.00",
                "max_transaction": "15000.00",
                "approval_threshold": "25000.00",
                "version": 1,
                "valid_from": now.isoformat(),
                "valid_until": (now + timedelta(days=365)).isoformat(),
                "milestone_required": False,
            },
        )
        escrow_policy = Policy(
            organization_id=org.id,
            name="Vendor Milestone Escrow",
            config={
                "beneficiary_id": users["vendor"].id,
                "merchant_ids": [],
                "allowed_mcc": [],
                "budget": "20000.00",
                "budget_remaining": "0.00",
                "spent": "0.00",
                "max_transaction": "20000.00",
                "approval_threshold": "25000.00",
                "version": 1,
                "valid_from": now.isoformat(),
                "valid_until": (now + timedelta(days=180)).isoformat(),
                "milestone_required": True,
            },
        )
        db.add_all([travel_policy, escrow_policy])
        db.flush()

        travel_token = Token(
            token_uid="e1a2d3f4-1111-4111-8111-111111111111",
            organization_id=org.id,
            owner_id=users["employee"].id,
            policy_id=travel_policy.id,
            initial_amount=Decimal("30000.00"),
            remaining=Decimal("30000.00"),
            valid_until=now + timedelta(days=365),
        )
        escrow_token = Token(
            token_uid="e1a2d3f4-2222-4222-8222-222222222222",
            organization_id=org.id,
            owner_id=users["vendor"].id,
            policy_id=escrow_policy.id,
            initial_amount=Decimal("20000.00"),
            remaining=Decimal("20000.00"),
            valid_until=now + timedelta(days=180),
        )
        db.add_all([travel_token, escrow_token])
        db.flush()
        append_transaction(
            db, org.id, "issuance", Decimal("30000.00"), "treasury",
            f"token:{travel_token.token_uid}", "settled", users["org_admin"].id, travel_token
        )
        append_transaction(
            db, org.id, "issuance", Decimal("20000.00"), "treasury",
            f"token:{escrow_token.token_uid}", "settled", users["org_admin"].id, escrow_token
        )
        db.add(
            InsurancePolicy(
                organization_id=org.id,
                employee_id=users["employee"].id,
                insurance_type="travel",
                insurer="Simulated Bharat Travel Cover",
                policy_name="Demo Travel Insurance",
                policy_number="SIM-TRAVEL-1001",
                coverage_amount=Decimal("500000.00"),
                premium=Decimal("2499.00"),
                start_date=now - timedelta(days=30),
                expiry_date=now + timedelta(days=60),
                status="active",
                nominee_name="Demo Nominee",
                nominee_relation="Spouse",
                nominee_contact="nominee@erupeer.local",
                insurer_contact="claims-desk@simulated-insurer.local · +91-1800-000-000",
                claims_url="https://example.com/simulated-insurer/claims",
                claims_instructions=(
                    "This is simulated insurance for the PoC. For a real claim, use the insurer's official claims link. "
                    "Internal claim-support tickets in this app are for HR help only and are not insurer approvals."
                ),
                renewal_reminder_days=30,
                simulated=True,
            )
        )
        db.commit()
        print("Demo data created.")
        _print_accounts()


if __name__ == "__main__":
    import sys

    if "--reset-passwords" in sys.argv[1:]:
        reset_demo_passwords()
    else:
        seed()
