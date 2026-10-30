import os

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


_settings = get_settings()
_database_url = _settings.database_url
# SQLite is allowed only for pytest (in-memory / placeholder). The running app must use PostgreSQL.
_connect_args = {"check_same_thread": False} if _database_url.startswith("sqlite") else {}
engine = create_engine(
    _database_url,
    pool_pre_ping=True,
    pool_recycle=300,
    connect_args=_connect_args,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def require_postgresql() -> None:
    """Fail fast unless DATABASE_URL is PostgreSQL (or tests opted into SQLite)."""
    if _database_url.startswith("postgresql"):
        return
    if os.environ.get("ERUPEE_ALLOW_SQLITE") == "1" and _database_url.startswith("sqlite"):
        return
    raise RuntimeError(
        "Project E-Rupee requires PostgreSQL. "
        "Set DATABASE_URL=postgresql+psycopg://erupee:erupee_local_pass@127.0.0.1:5434/project_eru "
        "in .env and run .\\database\\setup_postgres.ps1"
    )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def verify_database_connection() -> dict:
    """Open a real connection and return identity info. Raises on failure."""
    require_postgresql()
    with engine.connect() as conn:
        db_name = conn.execute(text("SELECT current_database()")).scalar()
        db_user = conn.execute(text("SELECT current_user")).scalar()
        return {
            "connected": True,
            "name": db_name,
            "user": db_user,
            "url_scheme": _database_url.split("://", 1)[0],
        }
