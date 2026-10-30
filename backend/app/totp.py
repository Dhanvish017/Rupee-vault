"""Authenticator-app codes (TOTP) with the secret encrypted at rest.

No SMS or email gateway exists in this local PoC, so the second step is a
standard 30-second code from an authenticator app.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings

PERIOD = 30
DIGITS = 6


def generate_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def provisioning_uri(secret: str, email: str) -> str:
    label = quote(f"E-Rupee:{email}")
    issuer = quote("E-Rupee")
    return f"otpauth://totp/{label}?secret={secret}&issuer={issuer}&digits={DIGITS}&period={PERIOD}"


def qr_svg(uri: str) -> str:
    import segno

    return segno.make(uri, error="m").svg_inline(scale=4, border=2)


def current_code(secret: str, now: float | None = None) -> str:
    moment = time.time() if now is None else now
    return _code_at(secret, int(moment // PERIOD))


def matches(secret: str, code: str, now: float | None = None) -> bool:
    cleaned = "".join(char for char in code if char.isdigit())
    if len(cleaned) != DIGITS:
        return False
    moment = time.time() if now is None else now
    step = int(moment // PERIOD)
    for candidate in (step - 1, step, step + 1):
        if hmac.compare_digest(_code_at(secret, candidate), cleaned):
            return True
    return False


def protect(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def reveal(stored: str) -> str:
    try:
        return _fernet().decrypt(stored.encode()).decode()
    except (InvalidToken, ValueError):
        return ""


def _fernet() -> Fernet:
    digest = hashlib.sha256(get_settings().jwt_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _code_at(secret: str, step: int) -> str:
    padded = secret.strip().upper().replace(" ", "")
    padded += "=" * ((8 - len(padded) % 8) % 8)
    key = base64.b32decode(padded)
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 10**DIGITS:0{DIGITS}d}"
