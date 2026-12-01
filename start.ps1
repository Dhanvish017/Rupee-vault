<#
.SYNOPSIS
  One-command local start for Project E-Rupee (Node.js + SQLite).

.DESCRIPTION
  - Uses Node.js and SQLite (no PostgreSQL service required)
  - Starts the API (http://localhost:8000) and the UI (http://localhost:5173)
#>
param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$Frontend = Join-Path $PSScriptRoot "frontend"

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

# ---- Prerequisites ---------------------------------------------------------
Step "Checking prerequisites"
try { $nodeVersion = (& node --version) } catch { Fail "Node.js 20+ was not found. Install it from https://nodejs.org/ and re-run." }
Write-Host "Node:   $nodeVersion"

# ---- .env ------------------------------------------------------------------
if (-not (Test-Path ".env")) {
    Step "Creating .env from .env.example"
    $secret = -join ((1..64) | ForEach-Object { "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[(Get-Random -Maximum 62)] })
    (Get-Content ".env.example") -replace "^JWT_SECRET=.*$", "JWT_SECRET=$secret" | Set-Content ".env" -Encoding UTF8
    Write-Host ".env created with a random JWT_SECRET."
}

# ---- Dependencies ----------------------------------------------------------
if (-not (Test-Path "node_modules")) {
    Step "Installing backend dependencies"
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
}

if (-not (Test-Path (Join-Path $Frontend "node_modules"))) {
    Step "Installing frontend dependencies"
    Push-Location $Frontend
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm install in frontend failed." }
    Pop-Location
}

# ---- Run -------------------------------------------------------------------
Step "Starting the Node.js + SQLite API on http://localhost:8000 (new window)"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$PSScriptRoot'; node backend-node/server.js"

Step "Starting the UI on http://localhost:5173 (new window)"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Frontend'; npm run dev"

Write-Host ""
Write-Host "Project E-Rupee is starting." -ForegroundColor Green
Write-Host "  Backend:   http://localhost:8000 (Node.js + SQLite)"
Write-Host "  UI:        http://localhost:5173"
Write-Host "  Database:  database/erupee_sqlite.db"
Write-Host "  Close the two new windows to stop the servers."

if (-not $NoBrowser) {
    Start-Sleep -Seconds 3
    Start-Process "http://localhost:5173"
}
