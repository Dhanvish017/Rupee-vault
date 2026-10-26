from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.config import get_settings
from app.database import SessionLocal
from app.ledger import append_transaction
from app.models import Merchant, Organization, PlatformSetting, Policy, Token, User
from app.security import hash_password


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
        role_users = [
            ("superadmin@erupeer.local", "Demo Super Admin", "super_admin", None),
            ("orgadmin@erupeer.local", "Demo Organization Admin", "org_admin", org.id),
            ("employee@erupeer.local", "Demo Employee", "employee", org.id),
            ("vendor@erupeer.local", "Demo Vendor", "vendor", org.id),
            ("finance@erupeer.local", "Demo Finance", "finance", org.id),
        ]
        users = {}
        for email, name, role, organization_id in role_users:
            user = User(
                email=email,
                full_name=name,
                role=role,
                organization_id=organization_id,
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
        print("Demo data created. Use the configured DEMO_PASSWORD for the five documented users.")


if __name__ == "__main__":
    seed()
