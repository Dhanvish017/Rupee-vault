from datetime import datetime, timedelta, timezone
from functools import lru_cache

from jose import JWTError, jwt
from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import User

ALGORITHM = "HS256"
password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return password_hash.verify(password, hashed)


def create_access_token(user: User) -> str:
    settings = get_settings()
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    claims = {
        "sub": str(user.id),
        "role": user.role,
        "org": str(user.organization_id) if user.organization_id else None,
        "purpose": "access",
        "exp": expires,
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=ALGORITHM)


def create_mfa_token(user: User, purpose: str) -> str:
    settings = get_settings()
    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    claims = {"sub": str(user.id), "purpose": purpose, "exp": expires}
    return jwt.encode(claims, settings.jwt_secret, algorithm=ALGORITHM)


def read_token_claims(token: str) -> dict:
    try:
        return jwt.decode(token, get_settings().jwt_secret, algorithms=[ALGORITHM])
    except JWTError:
        from fastapi import HTTPException

        raise HTTPException(status_code=401, detail="This verification step has expired. Sign in again.") from None


def get_user_from_token(token: str, db: Session) -> User:
    try:
        claims = jwt.decode(token, get_settings().jwt_secret, algorithms=[ALGORITHM])
        if claims.get("purpose", "access") != "access":
            raise JWTError("not an access token")
        user_id = int(claims.get("sub", ""))
    except (JWTError, ValueError):
        from fastapi import HTTPException

        raise HTTPException(status_code=401, detail="Invalid or expired access token") from None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        from fastapi import HTTPException

        raise HTTPException(status_code=401, detail="Account is unavailable")
    return user
