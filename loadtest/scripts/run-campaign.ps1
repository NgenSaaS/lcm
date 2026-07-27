# Orchestrate k6 profiles on Windows.
# Usage: pwsh ./scripts/run-campaign.ps1 smoke
param(
  [Parameter(Position = 0)]
  [ValidateSet('smoke', 'average', 'peak', 'spike', 'soak', 'stress', 'mixed', 'login_429', 'all-quick')]
  [string]$Profile = 'smoke'
)

$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

if (-not $env:BASE_URL) { $env:BASE_URL = 'http://127.0.0.1:8000' }
if (-not $env:LOAD_EMAIL) { $env:LOAD_EMAIL = 'admin@demo.com' }

$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$OutDir = Join-Path $Root "results\$stamp"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function Invoke-K6([string]$Name) {
  Write-Host "=== k6 $Name ==="
  $summary = Join-Path $OutDir "$Name-summary.json"
  $log = Join-Path $OutDir "$Name.log"
  $args = @(
    'run',
    '-e', "BASE_URL=$($env:BASE_URL)",
    '-e', "LOAD_EMAIL=$($env:LOAD_EMAIL)",
    '-e', "LOAD_PASSWORD=$($env:LOAD_PASSWORD)",
    '-e', "TENANT_SLUG=$($env:TENANT_SLUG)",
    '--summary-export', $summary,
    "k6/$Name.js"
  )
  & k6 @args 2>&1 | Tee-Object -FilePath $log
}

$profiles = @($Profile)
if ($Profile -eq 'all-quick') {
  $profiles = @('smoke', 'average', 'peak', 'spike', 'mixed', 'login_429')
}

foreach ($p in $profiles) {
  try {
    Invoke-K6 $p
  } catch {
    Write-Warning "$p failed: $_"
  }
}

$report = Join-Path $OutDir 'REPORT.md'
@"
# Load campaign run $stamp

- BASE_URL: ``$($env:BASE_URL)``
- Profile: ``$Profile``
- Fill SLO table from docs/load-test-report-TEMPLATE.md
- Artifacts: ``$OutDir``
"@ | Set-Content -Path $report -Encoding UTF8

Write-Host "Wrote $report"
