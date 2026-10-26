from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.config import get_settings
from app.database import SessionLocal
from app.ledger import append_transaction
from app.models import Merchant, Organization, PlatformSetting, Policy, Token, User
from app.security import hash_password


DEMO_ACCOUNTS = [
    ("superadmin@erupeer.local", "Demo Super Admin", "super_admin"),
    ("orgadmin@erupeer.local", "Demo Organization Admin", "org_admin"),
    ("employee@erupeer.local", "Demo Employee", "employee"),
    ("vendor@erupeer.local", "Demo Vendor", "vendor"),
    ("finance@erupeer.local", "Demo Finance", "finance"),
]


def _print_accounts() -> None:
    print("Demo accounts (password = DEMO_PASSWORD from .env):")
    for email, _name, role in DEMO_ACCOUNTS:
        print(f"  {role:<12} {email}")


def reset_demo_passwords() -> None:
    """Re-hash the five demo accounts with the current DEMO_PASSWORD.

    Useful when the database was seeded with a different password than the one
    now in .env, which otherwise shows up only as "Email or password is incorrect".
    """
    settings = get_settings()
    if not settings.demo_password or len(settings.demo_password) < 12:
        raise RuntimeError("Set DEMO_PASSWORD to a local password of at least 12 characters first.")
    with SessionLocal() as db:
        emails = [email for email, _name, _role in DEMO_ACCOUNTS]
        users = db.scalars(select(User).where(User.email.in_(emails))).all()
        if not users:
            raise RuntimeError("No demo accounts found. Run `python -m app.seed` first.")
        for user in users:
            user.password_hash = hash_password(settings.demo_password)
            user.totp_secret = None
            user.totp_enabled = False
            user.pin_hash = None
            user.provisioned_password = None
        db.commit()
        print(f"Reset passwords for {len(users)} demo accounts to the current DEMO_PASSWORD.")
        print("The 6-digit sign-in code was cleared. Each account creates a new one on the next sign-in.")
        _print_accounts()


def seed() -> None:
    settings = get_settings()
    if not settings.demo_password or len(settings.demo_password) < 12:
        raise RuntimeError("Set DEMO_PASSWORD to a local password of at least 12 characters before seeding.")
    demo_issuance = Decimal("50000.00")
    if settings.simulated_treasury_balance < demo_issuance:
        raise RuntimeError("SIMULATED_TREASURY_BALANCE must cover the ₹50,000 demo allocations.")
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        org = db.scalar(select(Organization).where(Organization.name == "Northstar Demo Organization"))
        if org is not None:
            print("Demo organization already exists; seed made no changes.")
            print("If login fails, run `python -m app.seed --reset-passwords` to apply the DEMO_PASSWORD in .env.")
            _print_accounts()
            return
        org = Organization(name="Northstar Demo Organization")
        db.add(org)
        db.flush()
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
        for email, name, role in DEMO_ACCOUNTS:
            user = User(
                email=email,
                full_name=name,
                role=role,
                organization_id=None if role == "super_admin" else org.id,
                password_hash=hash_password(settings.demo_password),
            )
            db.add(user)
            db.flush()
            users[role] = user

        merchants = [
            ("AIR-01", "Northstar Air", "4511"),
            ("HOTEL-01", "Northstar Hotels", "7011"),
            ("CAB-01", "Northstar Cabs", "4121"),
            ("OTHER-01", "Unapproved Retail Demo", "5399"),
        ]
        for code, name, mcc in merchants:
            db.add(
                Merchant(
                    organization_id=org.id,
                    merchant_code=code,
                    name=name,
                    mcc=mcc,
                    verified=True,
                )
            )
        db.flush()

        travel_policy = Policy(
            organization_id=org.id,
            name="Corporate Travel Allowance",
            config={
                "beneficiary_id": users["employee"].id,
                "merchant_ids": ["AIR-01", "HOTEL-01", "CAB-01"],
                "allowed_mcc": ["4511", "7011", "4121"],
                "budget": "30000.00",
                "budget_remaining": "0.00",
                "spent": "0.00",
                "max_transaction": "15000.00",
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
        db.commit()
        print("Demo data created.")
        _print_accounts()


if __name__ == "__main__":
    import sys

    if "--reset-passwords" in sys.argv[1:]:
        reset_demo_passwords()
    else:
        seed()
