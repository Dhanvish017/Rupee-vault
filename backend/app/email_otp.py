"""Email one-time codes for the second sign-in step.

Codes are short-lived, single-use, and hashed at rest. They are sent from
MAIL_FROM to the user's email through SMTP. Sign-in fails closed when email
delivery is not configured or the message cannot be sent.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import smtplib
import time
from dataclasses import dataclass
from email.message import EmailMessage

from app.config import get_settings

logger = logging.getLogger("erupee.email_otp")

TTL_SECONDS = 300
_pending: dict[int, tuple[str, float]] = {}
_outbox: list[dict] = []


@dataclass(frozen=True)
class DeliveryResult:
    sent: bool
    mode: str  # "smtp" | "console"
    detail: str


def _purge(now: float) -> None:
    expired = [user_id for user_id, (_digest, exp) in _pending.items() if exp <= now]
    for user_id in expired:
        _pending.pop(user_id, None)


def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if not domain:
        return "***"
    if len(local) <= 2:
        visible = local[:1] + "*"
    else:
        visible = local[0] + ("*" * min(6, len(local) - 2)) + local[-1]
    return f"{visible}@{domain}"


def _digest(code: str) -> str:
    secret = get_settings().jwt_secret.encode("utf-8")
    return hmac.new(secret, code.encode("utf-8"), hashlib.sha256).hexdigest()


def issue_code(user_id: int) -> str:
    now = time.time()
    _purge(now)
    code = f"{secrets.randbelow(1_000_000):06d}"
    _pending[user_id] = (_digest(code), now + TTL_SECONDS)
    return code


def verify_code(user_id: int, code: str) -> bool:
    now = time.time()
    _purge(now)
    stored = _pending.get(user_id)
    if stored is None:
        return False
    digest, expires = stored
    if expires <= now:
        _pending.pop(user_id, None)
        return False
    if not hmac.compare_digest(digest, _digest(code)):
        return False
    _pending.pop(user_id, None)
    return True


def clear_code(user_id: int) -> None:
    _pending.pop(user_id, None)


def latest_outbox_code(email: str) -> str | None:
    needle = email.strip().lower()
    for item in reversed(_outbox):
        if item.get("to", "").lower() == needle:
            return str(item.get("code") or "") or None
    return None


def clear_outbox() -> None:
    _outbox.clear()


def _build_message(*, to_email: str, full_name: str, code: str) -> EmailMessage:
    settings = get_settings()
    message = EmailMessage()
    message["Subject"] = "Your E-Rupee verification code"
    sender = settings.mail_from.strip() or (settings.smtp_username or "").strip()
    if sender.endswith(".local"):
        sender = (settings.smtp_username or "").strip()
    message["From"] = sender
    message["To"] = to_email
    message.set_content(
        f"Hello {full_name},\n\n"
        f"Your E-Rupee sign-in verification code is: {code}\n\n"
        f"It expires in {TTL_SECONDS // 60} minutes. If you did not try to sign in, ignore this email.\n\n"
        f"— Project E-Rupee (local simulation)\n"
    )
    return message


def deliver_code(*, to_email: str, full_name: str, code: str) -> DeliveryResult:
    settings = get_settings()
    if not settings.smtp_host or not settings.smtp_username or not settings.smtp_password:
        logger.error("Email OTP delivery is unavailable: Gmail SMTP credentials are not configured.")
        return DeliveryResult(
            sent=False,
            mode="unconfigured",
            detail="Add your Gmail address and App Password to SMTP_USERNAME and SMTP_PASSWORD in .env, then restart the backend.",
        )

    sender = settings.mail_from.strip()
    if not sender or sender.endswith(".local"):
        sender = settings.smtp_username.strip()
    if not sender:
        return DeliveryResult(
            sent=False,
            mode="unconfigured",
            detail="Set MAIL_FROM to your Gmail address in .env, then restart the backend.",
        )
    message = _build_message(to_email=to_email, full_name=full_name, code=code)
    try:
        if settings.smtp_use_ssl:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password or "")
                smtp.send_message(message)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
                if settings.smtp_use_tls:
                    smtp.starttls()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password or "")
                smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        logger.exception("Failed to send verification email to %s", mask_email(to_email))
        return DeliveryResult(
            sent=False,
            mode="smtp",
            detail="Could not send the verification email. Check SMTP settings and the account email address.",
        )

    logger.info("Verification email sent to %s from %s", mask_email(to_email), settings.mail_from)
    return DeliveryResult(sent=True, mode="smtp", detail=f"Sent from {settings.mail_from}.")


def issue_and_deliver(*, user_id: int, to_email: str, full_name: str) -> tuple[str, DeliveryResult]:
    code = issue_code(user_id)
    delivery = deliver_code(to_email=to_email, full_name=full_name, code=code)
    if not delivery.sent:
        clear_code(user_id)
    return code, delivery
