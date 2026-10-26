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
        "exp": expires,
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=ALGORITHM)


def get_user_from_token(token: str, db: Session) -> User:
    try:
        claims = jwt.decode(token, get_settings().jwt_secret, algorithms=[ALGORITHM])
        user_id = int(claims.get("sub", ""))
    except (JWTError, ValueError):
        from fastapi import HTTPException

        raise HTTPException(status_code=401, detail="Invalid or expired access token") from None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        from fastapi import HTTPException

        raise HTTPException(status_code=401, detail="Account is unavailable")
    return user
