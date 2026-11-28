import os
from pathlib import Path
from uuid import uuid4

os.environ.setdefault("JWT_SECRET", "test-only-secret-not-for-use-outside-tests")
os.environ.setdefault("DATABASE_URL", "sqlite:///./test-placeholder.db")
# App startup rejects SQLite unless this escape hatch is set (pytest only).
os.environ.setdefault("ERUPEE_ALLOW_SQLITE", "1")
os.environ.setdefault("SIGNING_KEY_PATH", str(Path(".test-signing-key.pem").resolve()))
# Keep tests off the network: email verification codes are captured in memory.
os.environ.setdefault("ERUPEE_TESTING", "1")

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app


@pytest.fixture
def client(tmp_path):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)

    def override_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    os.environ["SIGNING_KEY_PATH"] = str(tmp_path / "signing.pem")
    from app.config import get_settings

    get_settings.cache_clear()
    from app.email_otp import clear_outbox

    clear_outbox()
    yield TestClient(app, client=(f"testclient-{uuid4().hex}", 50000)), TestingSession
    clear_outbox()
    app.dependency_overrides.clear()
    engine.dispose()
