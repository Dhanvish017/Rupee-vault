<#
.SYNOPSIS
  One-command local start for the Project E-Rupee PoC (Windows PowerShell).

.DESCRIPTION
  - Creates .env from .env.example on first run (with a random JWT secret)
  - Creates the Python virtual environment under backend/ and installs dependencies
  - Applies database migrations and seeds the demo organization
  - Installs frontend dependencies
  - Starts the API (http://localhost:8000) and the UI (http://localhost:5173)

.EXAMPLE
  .\start.ps1
  .\start.ps1 -ResetPasswords
  .\start.ps1 -NoBrowser
#>
param(
    [switch]$ResetPasswords,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$Backend = Join-Path $PSScriptRoot "backend"
$Database = Join-Path $PSScriptRoot "database"
$Frontend = Join-Path $PSScriptRoot "frontend"

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

# ---- Prerequisites ---------------------------------------------------------
Step "Checking prerequisites"
$python = $null
foreach ($candidate in @("py -3.11", "py -3.12", "py -3.13", "py -3", "python")) {
    try {
        $version = & cmd /c "$candidate --version 2>&1"
        if ($LASTEXITCODE -eq 0 -and $version -match "Python 3\.(1[1-9]|[2-9]\d)") { $python = $candidate; break }
    } catch {}
}
if (-not $python) { Fail "Python 3.11+ was not found. Install it from https://www.python.org/downloads/ and re-run." }
Write-Host "Python: $(& cmd /c "$python --version 2>&1")"

try { $nodeVersion = (& node --version) } catch { Fail "Node.js 20+ was not found. Install it from https://nodejs.org/ and re-run." }
Write-Host "Node:   $nodeVersion"

# ---- .env ------------------------------------------------------------------
if (-not (Test-Path ".env")) {
    Step "Creating .env from .env.example"
    $secret = -join ((1..64) | ForEach-Object { "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[(Get-Random -Maximum 62)] })
    (Get-Content ".env.example") -replace "^JWT_SECRET=.*$", "JWT_SECRET=$secret" | Set-Content ".env" -Encoding UTF8
    Write-Host ".env created with a random JWT_SECRET. Demo password: LocalDemoPass123!  (edit DEMO_PASSWORD in .env to change it)"
}

# ---- Python environment (backend/.venv) ------------------------------------
$venvPython = Join-Path $Backend ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    Step "Creating Python virtual environment (backend\.venv)"
    & cmd /c "$python -m venv `"$Backend\.venv`""
}

Step "Installing Python dependencies"
& $venvPython -m pip install --quiet --disable-pip-version-check -r (Join-Path $Backend "requirements.txt")
if ($LASTEXITCODE -ne 0) { Fail "pip install failed." }

# ---- Database (PostgreSQL only) --------------------------------------------
$dbUrl = ""
if (Test-Path ".env") {
    $dbUrl = (Get-Content ".env" | Where-Object { $_ -match "^DATABASE_URL=" } | Select-Object -First 1)
}
if ($dbUrl -notmatch "postgresql") {
    Fail "DATABASE_URL in .env must be PostgreSQL (postgresql+psycopg://...). See .env.example, then run .\database\setup_postgres.ps1"
}
Step "Ensuring PostgreSQL database exists, migrates, and seeds"
& $venvPython (Join-Path $Database "bootstrap.py")
if ($LASTEXITCODE -ne 0) {
    Fail "PostgreSQL setup failed. Run .\database\setup_postgres.ps1 (install/start Postgres first)."
}

if ($ResetPasswords) {
    Step "Resetting demo account passwords to DEMO_PASSWORD"
    Push-Location $Backend
    & $venvPython -m app.seed --reset-passwords
    Pop-Location
}

# ---- Frontend --------------------------------------------------------------
if (-not (Test-Path (Join-Path $Frontend "node_modules"))) {
    Step "Installing frontend dependencies (first run only)"
    Push-Location $Frontend
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm install failed." }
    Pop-Location
}

# ---- Run -------------------------------------------------------------------
Step "Starting the API on http://localhost:8000 (new window)"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Backend'; .\.venv\Scripts\Activate.ps1; uvicorn app.main:app --reload"

Step "Starting the UI on http://localhost:5173 (new window)"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Frontend'; npm run dev"

Write-Host ""
Write-Host "Project E-Rupee is starting." -ForegroundColor Green
Write-Host "  UI:        http://localhost:5173"
Write-Host "  API docs:  http://localhost:8000/docs"
Write-Host "  Sign in with any demo account shown on the login page and the DEMO_PASSWORD from .env."
Write-Host "  Close the two new windows to stop the servers."

if (-not $NoBrowser) {
    Start-Sleep -Seconds 4
    Start-Process "http://localhost:5173"
}
