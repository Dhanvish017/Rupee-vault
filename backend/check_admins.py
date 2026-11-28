from sqlalchemy import select
from app.config import get_settings
from app.database import SessionLocal
from app.models import User

print("Email loaded from .env:", get_settings().superadmin_email)
with SessionLocal() as db:
    for u in db.scalars(select(User).where(User.role == "super_admin")):
        print(u.id, u.email, u.role, "active" if u.is_active else "inactive")
        print("---- Spandana accounts ----")
with SessionLocal() as db:
    for u in db.scalars(select(User).where(User.email.like("%spandana%"))):
        print(u.id, u.email, u.role, "active" if u.is_active else "inactive", "org:", u.organization_id)