# Start the full Logistics CRM stack locally with Docker Desktop (Windows PowerShell).
#   powershell -ExecutionPolicy Bypass -File scripts\local-up.ps1          # build + start + seed
#   powershell -ExecutionPolicy Bypass -File scripts\local-up.ps1 -NoSeed  # skip demo data
#   docker compose down            # stop (data kept)   |   docker compose down -v   # stop + wipe data
param([switch]$NoSeed)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

try { docker info --format '{{.ServerVersion}}' | Out-Null }
catch { Write-Error 'Docker Desktop is not running. Start it, wait until it says "Engine running", then re-run.'; exit 1 }

$env:DOCKER_BUILDKIT = '1'
Write-Host '==> Building images and starting containers (first build takes 10-20 minutes)...' -ForegroundColor Cyan
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Write-Error 'docker compose up failed - see the output above.'; exit 1 }

Write-Host '==> Waiting for the API to become healthy...' -ForegroundColor Cyan
$deadline = (Get-Date).AddMinutes(5)
do {
  Start-Sleep -Seconds 5
  try { $ok = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost:8080/api/health).StatusCode -eq 200 } catch { $ok = $false }
} until ($ok -or (Get-Date) -gt $deadline)
if (-not $ok) { Write-Error 'API did not become healthy. Check: docker compose logs api'; exit 1 }

if (-not $NoSeed) {
  Write-Host '==> Seeding demo workspaces (alpha, bravo, charlie)...' -ForegroundColor Cyan
  docker compose --profile seed run --rm demo-seed
}

Write-Host ''
Write-Host 'Ready:' -ForegroundColor Green
Write-Host '  Web app        http://localhost:5173   (workspace "alpha" on localhost)'
Write-Host '  API docs       http://localhost:8080/docs'
Write-Host '  Lead ingest    http://localhost:8090/health'
Write-Host '  Demo logins    admin@alpha.demo / Demo#Verify2026!    sales@alpha.demo / demo'
Write-Host '  Logs           docker compose logs -f api lead-ingest'
