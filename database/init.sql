-- Project E-Rupee — optional SQL bootstrap (run as a PostgreSQL superuser).
-- Prefer:  python database/bootstrap.py  or  .\database\setup_postgres.ps1

DO
$$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erupee') THEN
    CREATE ROLE erupee LOGIN PASSWORD 'erupee_local_pass';
  END IF;
END
$$;

SELECT 'CREATE DATABASE project_eru OWNER erupee'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'project_eru')\gexec

GRANT ALL PRIVILEGES ON DATABASE project_eru TO erupee;
