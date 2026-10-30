"""Create the PostgreSQL role + database for Project E-Rupee, then migrate + seed.

Usage (from repo root, with venv active):
  python database/bootstrap.py
  python database/bootstrap.py --migrate-only
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse, urlunparse

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
DATABASE = ROOT / "database"
DEFAULT_URL = "postgresql+psycopg://erupee:erupee_local_pass@127.0.0.1:5434/project_eru"


def load_connection_env() -> dict[str, str]:
    values: dict[str, str] = {}
    path = Path(__file__).with_name("connection.env")
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def database_url() -> str:
    env = load_connection_env()
    return os.environ.get("DATABASE_URL") or env.get("DATABASE_URL") or DEFAULT_URL


def admin_url(app_url: str) -> str:
    """Connect to the default 'postgres' maintenance DB as the same user when possible."""
    parsed = urlparse(app_url.replace("postgresql+psycopg://", "postgresql://", 1))
    admin = parsed._replace(path="/postgres")
    return urlunparse(admin).replace("postgresql://", "postgresql+psycopg://", 1)


def ensure_database(app_url: str) -> None:
    import psycopg
    from psycopg import sql

    parsed = urlparse(app_url.replace("postgresql+psycopg://", "postgresql://", 1))
    db_name = (parsed.path or "/project_eru").lstrip("/") or "project_eru"
    user = parsed.username or "erupee"
    password = parsed.password or "erupee_local_pass"
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or 5434

    candidates = [
        admin_url(app_url),
        f"postgresql+psycopg://postgres:postgres@{host}:{port}/postgres",
        f"postgresql+psycopg://postgres@{host}:{port}/postgres",
    ]

    last_error: Exception | None = None
    for candidate in candidates:
        dsn = candidate.replace("postgresql+psycopg://", "postgresql://", 1)
        try:
            with psycopg.connect(dsn, autocommit=True) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (user,))
                    if cur.fetchone() is None:
                        cur.execute(
                            sql.SQL("CREATE ROLE {} LOGIN PASSWORD {}").format(
                                sql.Identifier(user),
                                sql.Literal(password),
                            )
                        )
                        print(f"Created role '{user}'")
                    else:
                        print(f"Role '{user}' already exists")

                    cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,))
                    if cur.fetchone() is None:
                        cur.execute(
                            sql.SQL("CREATE DATABASE {} OWNER {}").format(
                                sql.Identifier(db_name),
                                sql.Identifier(user),
                            )
                        )
                        print(f"Created database '{db_name}'")
                    else:
                        print(f"Database '{db_name}' already exists")

                    cur.execute(
                        sql.SQL("GRANT ALL PRIVILEGES ON DATABASE {} TO {}").format(
                            sql.Identifier(db_name),
                            sql.Identifier(user),
                        )
                    )
            print(f"PostgreSQL ready at {host}:{port}/{db_name}")
            return
        except Exception as exc:  # noqa: BLE001 — try next admin candidate
            last_error = exc
            continue

    raise SystemExit(
        "Could not connect to PostgreSQL to create the database.\n"
        "Start PostgreSQL (or: docker compose -f database/docker-compose.yml up -d),\n"
        f"then re-run this script.\nLast error: {last_error}"
    )


def update_dotenv(app_url: str) -> None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        example = ROOT / ".env.example"
        if example.exists():
            env_path.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
        else:
            env_path.write_text(f"DATABASE_URL={app_url}\n", encoding="utf-8")

    lines = env_path.read_text(encoding="utf-8").splitlines()
    out: list[str] = []
    replaced = False
    for line in lines:
        if line.startswith("DATABASE_URL="):
            out.append(f"DATABASE_URL={app_url}")
            replaced = True
        elif line.strip().startswith("# DATABASE_URL=postgresql"):
            continue
        else:
            out.append(line)
    if not replaced:
        out.insert(0, f"DATABASE_URL={app_url}")
    env_path.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"Updated .env DATABASE_URL → {app_url}")


def run_migrate_and_seed() -> None:
    python = sys.executable
    env = os.environ.copy()
    env["DATABASE_URL"] = database_url()
    alembic_ini = DATABASE / "alembic.ini"
    # Clear settings cache side effects by running fresh processes.
    print("Running alembic upgrade head …")
    subprocess.check_call(
        [python, "-m", "alembic", "-c", str(alembic_ini), "upgrade", "head"],
        cwd=BACKEND,
        env=env,
    )
    print("Seeding demo data …")
    subprocess.check_call([python, "-m", "app.seed"], cwd=BACKEND, env=env)
    print("Done.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap Project E-Rupee PostgreSQL database")
    parser.add_argument("--migrate-only", action="store_true", help="Skip CREATE DATABASE; only migrate + seed")
    parser.add_argument("--url", default=None, help="Override DATABASE_URL")
    args = parser.parse_args()

    app_url = args.url or database_url()
    os.environ["DATABASE_URL"] = app_url
    update_dotenv(app_url)

    if not args.migrate_only:
        ensure_database(app_url)

    run_migrate_and_seed()


if __name__ == "__main__":
    main()
