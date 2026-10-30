<#
.SYNOPSIS
  Run Project E-Rupee locally with live reload AND a public HTTPS share link.

.DESCRIPTION
  Starts (if needed):
    - PostgreSQL check
    - API with uvicorn --reload  (Python edits apply automatically)
    - Vite dev server with HMR     (React/CSS edits apply automatically)
    - Cloudflare quick tunnel      (same public URL stays live)

  Edit files in this repo → save → public link updates (refresh if HMR misses).

.EXAMPLE
  .\share.ps1
#>
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "    $text" -ForegroundColor Green }

$Backend = Join-Path $PSScriptRoot "backend"
$venvPython = Join-Path $Backend ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) { Write-Host "Missing backend\.venv. Run .\start.ps1 first." -ForegroundColor Red; exit 1 }

$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" +
            [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + $env:Path

# ---- Postgres --------------------------------------------------------------
$pg = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pg -and $pg.Status -ne "Running") {
    Step "Starting PostgreSQL"
    try { Start-Service $pg.Name } catch { Write-Host "Start PostgreSQL manually, then re-run." -ForegroundColor Yellow }
}

# ---- Ensure DB / migrations -----------------------------------------------
Step "Checking database"
& $venvPython ".\database\bootstrap.py" | Out-Host
if ($LASTEXITCODE -ne 0) { Write-Host "Database bootstrap failed." -ForegroundColor Red; exit 1 }

# ---- API (reload) ----------------------------------------------------------
function Test-Url([string]$Url) {
    try { Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

if (-not (Test-Url "http://127.0.0.1:8000/api/auth/captcha")) {
    Step "Starting API with live reload on :8000"
    Start-Process -FilePath $venvPython -ArgumentList @(
        "-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8000"
    ) -WorkingDirectory $Backend -WindowStyle Minimized
    $deadline = (Get-Date).AddSeconds(60)
    while (-not (Test-Url "http://127.0.0.1:8000/api/auth/captcha")) {
        if ((Get-Date) -gt $deadline) { Write-Host "API did not start." -ForegroundColor Red; exit 1 }
        Start-Sleep -Seconds 1
    }
}
Ok "API ready (uvicorn --reload)"

# ---- UI (HMR) – this repo only --------------------------------------------
$uiPort = 5173
$uiOk = Test-Url "http://127.0.0.1:$uiPort/"
# If something else already owns 5173, prefer a free port for THIS project.
if ($uiOk) {
    # Leave existing server; Vite HMR still serves whoever started it.
    Ok "UI already responding on :$uiPort"
} else {
    Step "Starting Vite UI with HMR on :$uiPort"
    Start-Process -FilePath "cmd.exe" -ArgumentList @(
        "/c", "npm run dev -- --host 127.0.0.1 --port $uiPort"
    ) -WorkingDirectory (Join-Path $PSScriptRoot "frontend") -WindowStyle Minimized
    $deadline = (Get-Date).AddSeconds(90)
    while (-not (Test-Url "http://127.0.0.1:$uiPort/")) {
        if ((Get-Date) -gt $deadline) { Write-Host "UI did not start." -ForegroundColor Red; exit 1 }
        Start-Sleep -Seconds 1
    }
    Ok "UI ready (Vite HMR)"
}

# ---- cloudflared -----------------------------------------------------------
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Step "Installing cloudflared"
    winget install --id Cloudflare.cloudflared -e --accept-package-agreements --accept-source-agreements --disable-interactivity
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + $env:Path
}

Write-Host @"

============================================================
  LIVE PUBLIC SHARE
  - Edit backend (.py)  → API reloads → public link updates
  - Edit frontend (.tsx/.css) → HMR → public link updates
  Keep this window open. Ctrl+C stops only the tunnel.
============================================================

"@ -ForegroundColor Green

& cloudflared tunnel --url "http://127.0.0.1:$uiPort" --no-autoupdate
