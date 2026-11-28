from functools import lru_cache
from decimal import Decimal
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/config.py → repo root is parents[2]
_REPO_ROOT = Path(__file__).resolve().parents[2]
_BACKEND_ROOT = Path(__file__).resolve().parents[1]
_ENV_FILE = _REPO_ROOT / ".env"


class Settings(BaseSettings):
    # PostgreSQL is the only app database. Create/start it with: .\database\setup_postgres.ps1
    database_url: str = "postgresql+psycopg://erupee:erupee_local_pass@127.0.0.1:5434/project_eru"
    jwt_secret: str
    access_token_minutes: int = 60
    demo_password: str | None = None
    # Immutable platform accounts — email/password only changeable via .env (+ seed sync).

    # superadmin_email: str = "spandanaindira19@gmail.com"
    # superadmin_password: str = "Spandu@19090"
    # finance_email: str = "spandanaindira02@gmail.com"
    # finance_password: str = "Spandu@19090"

    superadmin_email: str 
    superadmin_password: str 
    finance_email: str 
    finance_password: str 
    
    signing_key_path: str = str(_BACKEND_ROOT / ".local" / "ed25519-private.pem")
    frontend_origin: str = "http://localhost:5173"
    rate_limit: str = "120/minute"
    # Tests run without SMTP: verification codes go to the in-memory outbox.
    erupee_testing: bool = False
    simulated_treasury_balance: Decimal = Field(
        default=Decimal("1000000.00"), gt=0, max_digits=14, decimal_places=2
    )
    # Sign-in verification email (optional SMTP). Without SMTP_HOST the code is
    # printed to the API console so local demos still work.
    mail_from: str = ""
    smtp_host: str | None = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False

    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE) if _ENV_FILE.exists() else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
