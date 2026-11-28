"""Super-admin and finance accounts whose credentials come only from .env."""
 
from __future__ import annotations
 
from sqlalchemy import select
from sqlalchemy.orm import Session
 
from app.config import get_settings
from app.models import User
from app.security import hash_password
 
 
def immutable_emails() -> set[str]:
    settings = get_settings()
    return {
        settings.superadmin_email.strip().lower(),
        settings.finance_email.strip().lower(),
    }
 
 
def is_immutable_account(user: User | None) -> bool:
    if user is None or not user.email:
        return False
    return user.email.strip().lower() in immutable_emails()
 
 
def demo_account_rows() -> list[tuple[str, str, str]]:
    """Email, display name, role — super_admin / finance use .env values."""
    settings = get_settings()
    return [
        (settings.superadmin_email.strip().lower(), "Platform Super Admin", "super_admin"),
        ("orgadmin@erupeer.local", "Demo Organization Admin", "org_admin"),
        ("employee@erupeer.local", "Demo Employee", "employee"),
        ("vendor@erupeer.local", "Demo Vendor", "vendor"),
        (settings.finance_email.strip().lower(), "Finance Controller", "finance"),
    ]
 
 
def password_for_role(role: str) -> str:
    settings = get_settings()
    if role == "super_admin":
        return settings.superadmin_password
    if role == "finance":
        return settings.finance_password
    if not settings.demo_password or len(settings.demo_password) < 12:
        raise RuntimeError("Set DEMO_PASSWORD to at least 12 characters for non-immutable demo accounts.")
    return settings.demo_password
 
 
def validate_immutable_settings() -> None:
    settings = get_settings()
    pairs = [
        ("SUPERADMIN_EMAIL", settings.superadmin_email, "SUPERADMIN_PASSWORD", settings.superadmin_password),
        ("FINANCE_EMAIL", settings.finance_email, "FINANCE_PASSWORD", settings.finance_password),
    ]
    for email_key, email, password_key, password in pairs:
        if "@" not in email or len(email.strip()) < 5:
            raise RuntimeError(f"Set a valid {email_key} in .env.")
        if len(password) < 12:
            raise RuntimeError(f"{password_key} must be at least 12 characters.")
    if settings.superadmin_email.strip().lower() == settings.finance_email.strip().lower():
        raise RuntimeError("SUPERADMIN_EMAIL and FINANCE_EMAIL must be different.")
 
 
def sync_immutable_accounts(db: Session) -> list[str]:
    """Create or update super_admin / finance from .env. Email + password are env-owned."""
    validate_immutable_settings()
    settings = get_settings()
    notes: list[str] = []
 
    specs = [
        ("super_admin", settings.superadmin_email.strip().lower(), settings.superadmin_password, "Platform Super Admin", None),
        ("finance", settings.finance_email.strip().lower(), settings.finance_password, "Finance Controller", "org"),
    ]
 
    for role, email, password, full_name, org_mode in specs:
        if role == "super_admin":
            user = db.scalar(select(User).where(User.email == email))
        else:
            user = db.scalar(select(User).where(User.role == role).order_by(User.id.asc()))
            if user is None:
                user = db.scalar(select(User).where(User.email == email))
        if user is None:
            org_id = None
            if org_mode == "org":
                from app.models import Organization
 
                org = db.scalar(select(Organization).order_by(Organization.id.asc()))
                org_id = org.id if org else None
            user = User(
                email=email,
                full_name=full_name,
                role=role,
                organization_id=org_id,
                password_hash=hash_password(password),
                is_active=True,
            )
            db.add(user)
            notes.append(f"Created immutable {role}: {email}")
        else:
            changed = []
            if user.email.strip().lower() != email:
                # Free the target email if another row holds it.
                clash = db.scalar(select(User).where(User.email == email, User.id != user.id))
                if clash is not None:
                    clash.email = f"replaced.{clash.id}.{clash.email}"
                    clash.is_active = False
                    # Persist the unique email change before assigning that same
                    # address to the immutable account.
                    db.flush()
                changed.append(f"email→{email}")
                user.email = email
            user.full_name = full_name
            user.role = role
            user.is_active = True
            user.password_hash = hash_password(password)
            user.pin_hash = None
            user.totp_secret = None
            user.totp_enabled = False
            user.provisioned_password = None
            if role == "super_admin":
                user.organization_id = None
            notes.append(f"Synced immutable {role}: {email}" + (f" ({', '.join(changed)})" if changed else ""))
 
    # Demote any other account that holds super_admin.
    super_email = settings.superadmin_email.strip().lower()
    for other in db.scalars(select(User).where(User.role == "super_admin", User.email != super_email)):
        other.role = "employee"
        other.is_active = False
        notes.append(f"Demoted extra super_admin: {other.email}")
 
    db.flush()
    return notes