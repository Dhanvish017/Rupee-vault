"""Phase 1 auth additions: logout and purpose-bound password reset."""

from sqlalchemy import select

from app.captcha import issue
from app.config import get_settings
from app.email_otp import latest_outbox_code
from app.models import AuditEvent, Organization, User
from app.security import hash_password, verify_password


def captcha_fields():
    challenge_id, answer, _image = issue()
    return {"captcha_id": challenge_id, "captcha_answer": answer}


def seed_user(Session, email="reset@test.local", password="old-password-12345"):
    db = Session()
    org = Organization(name="Reset Test Org")
    db.add(org)
    db.flush()
    user = User(
        email=email,
        full_name="Reset Test User",
        password_hash=hash_password(password),
        role="employee",
        organization_id=org.id,
    )
    db.add(user)
    db.commit()
    user_id = user.id
    db.close()
    return user_id


def sign_in(client, email, password="old-password-12345"):
    response = client.post(
        "/api/auth/login",
        data={"username": email, "password": password, **captcha_fields()},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mfa_required"] is True
    code = body.get("demo_code") or latest_outbox_code(email)
    assert code
    return client.post("/api/auth/mfa", json={"mfa_token": body["mfa_token"], "code": code})


def test_logout_requires_auth_and_writes_audit_event(client):
    api, Session = client
    assert api.post("/api/auth/logout").status_code == 401

    user_id = seed_user(Session)
    mfa = sign_in(api, "reset@test.local")
    token = mfa.json()["access_token"]
    response = api.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200, response.text
    assert response.json()["message"] == "Signed out."

    db = Session()
    try:
        actions = list(db.scalars(select(AuditEvent.action)))
    finally:
        db.close()
    assert "account.logout" in actions
    assert user_id is not None


def test_password_reset_request_is_generic_and_never_enumerates_accounts(client):
    api, Session = client
    seed_user(Session)
    generic = api.post("/api/auth/password-reset/request", json={"email": "nobody@test.local"})
    assert generic.status_code == 200
    assert generic.json()["message"] == "If an account exists for that email, a reset code has been sent."

    existing = api.post("/api/auth/password-reset/request", json={"email": "reset@test.local"})
    assert existing.status_code == 200
    assert existing.json() == generic.json()
    assert latest_outbox_code("reset@test.local", purpose="reset")
    assert latest_outbox_code("nobody@test.local", purpose="reset") is None


def test_password_reset_code_is_purpose_bound_and_single_use(client):
    api, Session = client
    seed_user(Session)
    assert api.post("/api/auth/password-reset/request", json={"email": "reset@test.local"}).status_code == 200
    reset_code = latest_outbox_code("reset@test.local", purpose="reset")
    assert reset_code

    # A reset code must not work as the sign-in second factor.
    login_response = api.post(
        "/api/auth/login",
        data={"username": "reset@test.local", "password": "old-password-12345", **captcha_fields()},
    )
    assert login_response.status_code == 200
    mfa_token = login_response.json()["mfa_token"]
    wrong_purpose = api.post("/api/auth/mfa", json={"mfa_token": mfa_token, "code": reset_code})
    assert wrong_purpose.status_code == 401

    bad = api.post(
        "/api/auth/password-reset/confirm",
        json={"email": "reset@test.local", "code": "000000" if reset_code != "000000" else "111111", "password": "brand-new-password-123"},
    )
    assert bad.status_code == 400

    ok = api.post(
        "/api/auth/password-reset/confirm",
        json={"email": "reset@test.local", "code": reset_code, "password": "brand-new-password-123"},
    )
    assert ok.status_code == 200, ok.text

    replay = api.post(
        "/api/auth/password-reset/confirm",
        json={"email": "reset@test.local", "code": reset_code, "password": "another-password-123"},
    )
    assert replay.status_code == 400

    db = Session()
    try:
        user = db.scalar(select(User).where(User.email == "reset@test.local"))
        assert verify_password("brand-new-password-123", user.password_hash)
        actions = list(db.scalars(select(AuditEvent.action)))
    finally:
        db.close()
    assert "account.password_reset_requested" in actions
    assert "account.password_reset_completed" in actions
    assert sign_in(api, "reset@test.local", "brand-new-password-123").status_code == 200


def test_immutable_accounts_cannot_be_password_reset(client):
    api, Session = client
    immutable_email = get_settings().superadmin_email.strip().lower()
    seed_user(Session, email=immutable_email)

    requested = api.post("/api/auth/password-reset/request", json={"email": immutable_email})
    assert requested.status_code == 200
    assert latest_outbox_code(immutable_email, purpose="reset") is None

    confirmed = api.post(
        "/api/auth/password-reset/confirm",
        json={"email": immutable_email, "code": "123456", "password": "replacement-password-123"},
    )
    assert confirmed.status_code == 400

    db = Session()
    try:
        user = db.scalar(select(User).where(User.email == immutable_email))
        assert verify_password("old-password-12345", user.password_hash)
    finally:
        db.close()


def test_password_reset_request_is_rate_limited(client):
    api, Session = client
    seed_user(Session)
    from app.main import limiter

    limiter.reset()
    try:
        statuses = [
            api.post("/api/auth/password-reset/request", json={"email": "reset@test.local"}).status_code
            for _ in range(7)
        ]
    finally:
        limiter.reset()
    assert 429 in statuses
