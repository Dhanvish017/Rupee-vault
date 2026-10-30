from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Organization, User
from app.security import get_user_from_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
DBSession = Annotated[Session, Depends(get_db)]


def current_user(token: Annotated[str, Depends(oauth2_scheme)], db: DBSession) -> User:
    user = get_user_from_token(token, db)
    if user.organization_id is not None:
        org = db.get(Organization, user.organization_id)
        if org is None or org.status != "active":
            raise HTTPException(status_code=403, detail="This organization is suspended or unavailable.")
    return user


def require_roles(*roles: str):
    def dependency(user: Annotated[User, Depends(current_user)]) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Your role cannot perform this action.")
        return user

    return dependency


def require_org(user: User) -> int:
    if user.organization_id is None:
        raise HTTPException(status_code=403, detail="An organization context is required.")
    return user.organization_id
