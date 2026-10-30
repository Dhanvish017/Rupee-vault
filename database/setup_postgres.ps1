<#
.SYNOPSIS
  Create/start local PostgreSQL for Project E-Rupee and migrate + seed it.

.DESCRIPTION
  1. Prefer Docker Compose (database/docker-compose.yml) if docker is available
  2. Otherwise use an existing local PostgreSQL install (psql / Windows service)
  3. Create role + database project_eru, point .env at it, alembic upgrade, seed

.EXAMPLE
  .\database\setup_postgres.ps1
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

$venvPython = Join-Path $Root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    Fail "Python venv missing. Run .\start.ps1 once, or: py -3.11 -m venv backend\.venv && .\backend\.venv\Scripts\pip install -r backend\requirements.txt"
}

$dataDir = Join-Path $PSScriptRoot "data"
if (-not (Test-Path $dataDir)) {
    New-Item -ItemType Directory -Path $dataDir | Out-Null
}

$started = $false

# ---- Docker path -----------------------------------------------------------
$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
    Step "Starting PostgreSQL with Docker Compose"
    & docker compose -f (Join-Path $PSScriptRoot "docker-compose.yml") up -d
    if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
    $started = $true
    Start-Sleep -Seconds 3
}

# ---- Existing PostgreSQL service ------------------------------------------
if (-not $started) {
    $svc = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($svc) {
        Step "Starting Windows PostgreSQL service: $($svc.Name)"
        if ($svc.Status -ne "Running") {
            try { Start-Service $svc.Name } catch { Fail "Could not start $($svc.Name). Run PowerShell as Administrator." }
        }
        $started = $true
    }
}

if (-not $started) {
    Write-Host @"

PostgreSQL is not running yet.

Option A — Docker Desktop
  1. Install Docker Desktop
  2. Re-run:  .\database\setup_postgres.ps1

Option B — Native PostgreSQL
  1. Install PostgreSQL 16 from https://www.postgresql.org/download/windows/
     (or: winget install PostgreSQL.PostgreSQL.16)
  2. Remember the postgres superuser password you set
  3. Start the PostgreSQL Windows service
  4. Re-run:  .\database\setup_postgres.ps1

"@ -ForegroundColor Yellow
    Fail "No PostgreSQL server detected."
}

Step "Creating database + applying migrations + seed"
& $venvPython (Join-Path $PSScriptRoot "bootstrap.py")
if ($LASTEXITCODE -ne 0) { Fail "bootstrap.py failed." }

Write-Host "`nPostgreSQL is ready." -ForegroundColor Green
Write-Host "DATABASE_URL is set in .env"
Write-Host "Restart the API so it picks up the new database, then open http://127.0.0.1:5173/"
