from functools import lru_cache
from decimal import Decimal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # SQLite needs no server and is the zero-setup default for the local PoC.
    # Point DATABASE_URL at PostgreSQL (see .env.example) for a multi-user demo.
    database_url: str = "sqlite:///./local_demo.db"
    jwt_secret: str
    access_token_minutes: int = 60
    demo_password: str | None = None
    signing_key_path: str = ".local/ed25519-private.pem"
    frontend_origin: str = "http://localhost:5173"
    rate_limit: str = "120/minute"
    simulated_treasury_balance: Decimal = Field(
        default=Decimal("1000000.00"), gt=0, max_digits=14, decimal_places=2
    )

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
