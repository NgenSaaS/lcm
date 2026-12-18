# Orchestrate k6 profiles on Windows.
# Usage: pwsh ./scripts/run-campaign.ps1 smoke|multi|all-multi-quick|all-multi|all-multi-prod|...
param(
  [Parameter(Position = 0)]
  [ValidateSet(
    'smoke', 'average', 'peak', 'spike', 'soak', 'stress', 'mixed', 'login_429',
    'all-quick',
    'multi', 'multi_smoke', 'multi_average', 'multi_peak', 'multi_spike', 'multi_soak',
    'prod_peak', 'prod_soak', 'prod_stress',
    'portal_burst',
    'all-multi-quick', 'all-multi', 'all-multi-prod'
  )]
  [string]$Profile = 'smoke'
)

$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

if (-not $env:BASE_URL) { $env:BASE_URL = 'https://alpha.exphosted.com:8443' }
if (-not $env:LOAD_EMAIL) { $env:LOAD_EMAIL = 'admin@alpha.demo' }
if (-not $env:ROOT_DOMAIN) { $env:ROOT_DOMAIN = 'exphosted.com' }
if (-not $env:WEB_HTTPS_PORT) { $env:WEB_HTTPS_PORT = '8443' }
if (-not $env:TENANTS) { $env:TENANTS = 'alpha,bravo,charlie' }

$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$ReportsRoot = if ($env:LOADTEST_REPORTS_DIR) { $env:LOADTEST_REPORTS_DIR } else { 'D:/E2E-Reports/loadtest' }
$OutDir = Join-Path $ReportsRoot $stamp
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$env:LOADTEST_STAMP = $stamp
$env:LOADTEST_OUT_DIR = $OutDir

Write-Host "Artifacts -> $OutDir"

$script:UseDockerK6 = $false
if (-not (Get-Command k6 -ErrorAction SilentlyContinue)) {
  if (Get-Command docker -ErrorAction SilentlyContinue) {
    $script:UseDockerK6 = $true
    Write-Host "k6 not on PATH - using docker.io/grafana/k6"
  } else {
    throw "k6 is not installed and Docker is unavailable. Install k6 or Docker."
  }
}

function Invoke-HealthGate {
  param([switch]$Strict)
  $url = "$($env:BASE_URL.TrimEnd('/'))/api/health/ready"
  Write-Host "Health gate: $url"
  try {
    $out = & curl.exe -skS --max-time 30 $url 2>&1
    Write-Host "health/ready -> $out"
    if ($Strict -and ("$out" -notmatch '"status"\s*:\s*"ready"')) {
      return $false
    }
    return $true
  } catch {
    Write-Warning "health/ready failed: $_"
    if ($Strict) { return $false }
    return $true
  }
}

function Start-DockerStatsSampler {
  param([string]$Label)
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return $null }
  $outFile = Join-Path $OutDir "resources-$Label.txt"
  "# docker stats every ~60s during $Label" | Set-Content -Path $outFile -Encoding utf8
  Write-Host "Resource sampler -> $outFile"
  $job = Start-Job -ScriptBlock {
    param($OutFile)
    while ($true) {
      $ts = [DateTime]::UtcNow.ToString('o')
      Add-Content -Path $OutFile -Value "`n=== $ts ==="
      try {
        docker stats --no-stream 2>&1 | Add-Content -Path $OutFile
      } catch {
        Add-Content -Path $OutFile -Value "docker stats error: $_"
      }
      Start-Sleep -Seconds 60
    }
  } -ArgumentList $outFile
  return $job
}

function Stop-DockerStatsSampler {
  param($Job)
  if ($null -eq $Job) { return }
  try {
    Stop-Job -Job $Job -ErrorAction SilentlyContinue
    Remove-Job -Job $Job -Force -ErrorAction SilentlyContinue
  } catch { }
}

function Invoke-K6 {
  param(
    [string]$Name,
    [string]$Script,
    [hashtable]$ExtraEnv = @{},
    [switch]$SampleResources
  )
  Write-Host "=== k6 $Name ($Script) ==="
  $summary = Join-Path $OutDir "$Name-summary.json"
  $log = Join-Path $OutDir "$Name.log"

  # Docker bind: export summary inside /scripts then copy — use relative paths under loadtest/
  $relSummary = "results/_campaign/$stamp/$Name-summary.json"
  $summaryDir = Join-Path $Root "results\_campaign\$stamp"
  New-Item -ItemType Directory -Force -Path $summaryDir | Out-Null
  $dockerSummary = "/scripts/$($relSummary.Replace('\','/'))"

  $envArgs = @(
    '-e', "BASE_URL=$($env:BASE_URL)",
    '-e', "LOAD_EMAIL=$($env:LOAD_EMAIL)",
    '-e', "LOAD_PASSWORD=$($env:LOAD_PASSWORD)",
    '-e', "TENANT_SLUG=$($env:TENANT_SLUG)",
    '-e', "TENANTS=$($env:TENANTS)",
    '-e', "ROOT_DOMAIN=$($env:ROOT_DOMAIN)",
    '-e', "WEB_HTTPS_PORT=$($env:WEB_HTTPS_PORT)",
    '-e', "DEMO_STAFF_PASSWORD=$($env:DEMO_STAFF_PASSWORD)",
    '-e', "DEMO_TENANT_ADMIN_PASSWORD=$($env:DEMO_TENANT_ADMIN_PASSWORD)",
    '-e', "DEMO_PORTAL_PASSWORD=$($env:DEMO_PORTAL_PASSWORD)",
    '-e', "CREATE_ENQUIRY=$($env:CREATE_ENQUIRY)",
    '-e', "SOAK_DURATION=$($env:SOAK_DURATION)",
    '-e', "STAFF_PERSONA=$($env:STAFF_PERSONA)",
    '-e', "STAFF_VUS_PER_TENANT=$($env:STAFF_VUS_PER_TENANT)",
    '-e', "PORTAL_VUS_PER_TENANT=$($env:PORTAL_VUS_PER_TENANT)",
    '-e', "PORTAL_DURATION=$($env:PORTAL_DURATION)",
    '-e', "MULTI_PROFILE=$($env:MULTI_PROFILE)"
  )
  foreach ($k in $ExtraEnv.Keys) {
    $envArgs += @('-e', "$k=$($ExtraEnv[$k])")
  }

  $sampler = $null
  if ($SampleResources) {
    $sampler = Start-DockerStatsSampler -Label $Name
  }

  $exit = 0
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($script:UseDockerK6) {
      $dockerArgs = @(
        'run', '--rm',
        '-v', "${Root}:/scripts",
        '-w', '/scripts'
      )
      # Local hosts map *.exphosted.com -> 127.0.0.1; inside Docker use host-gateway
      $hostTarget = if ($env:K6_DOCKER_HOST_IP) { $env:K6_DOCKER_HOST_IP } else { 'host-gateway' }
      foreach ($slug in ($env:TENANTS -split ',')) {
        $s = $slug.Trim()
        if ($s) {
          $dockerArgs += @('--add-host', "$s.$($env:ROOT_DOMAIN):$hostTarget")
        }
      }
      $dockerArgs += @(
        'grafana/k6',
        'run',
        '--insecure-skip-tls-verify'
      ) + $envArgs + @(
        '--summary-export', $dockerSummary,
        "/scripts/$($Script.Replace('\','/'))"
      )
      & docker @dockerArgs 2>&1 | ForEach-Object {
        $line = if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { "$_" }
        $line
      } | Tee-Object -FilePath $log
      $exit = $LASTEXITCODE
      $localDockerSummary = Join-Path $Root $relSummary
      if (Test-Path $localDockerSummary) {
        Copy-Item -Force $localDockerSummary $summary
      }
    } else {
      $k6Args = @('run', '--insecure-skip-tls-verify') + $envArgs + @('--summary-export', $summary, $Script)
      & k6 @k6Args 2>&1 | ForEach-Object {
        $line = if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { "$_" }
        $line
      } | Tee-Object -FilePath $log
      $exit = $LASTEXITCODE
    }
  } catch {
    Write-Warning "$Name failed: $_"
    $exit = 1
  } finally {
    $ErrorActionPreference = $prevEap
    Stop-DockerStatsSampler -Job $sampler
  }
  if ($exit -ne 0) {
    Write-Warning "$Name exited with code $exit"
  }
  return $exit
}

Invoke-HealthGate | Out-Null

$failed = 0
$profiles = @()
$script:AbortOnHealth = $false
$script:AbortAfterHeavy = @()

switch ($Profile) {
  'all-quick' {
    $profiles = @(
      @{ Name = 'smoke'; Script = 'k6/smoke.js'; Env = @{} },
      @{ Name = 'average'; Script = 'k6/average.js'; Env = @{} },
      @{ Name = 'peak'; Script = 'k6/peak.js'; Env = @{} },
      @{ Name = 'spike'; Script = 'k6/spike.js'; Env = @{} },
      @{ Name = 'mixed'; Script = 'k6/mixed.js'; Env = @{} },
      @{ Name = 'login_429'; Script = 'k6/login_429.js'; Env = @{} }
    )
  }
  'all-multi-quick' {
    $profiles = @(
      @{ Name = 'multi_smoke'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'smoke' } },
      @{ Name = 'multi_average'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'average' } },
      @{ Name = 'multi_peak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'peak' } },
      @{ Name = 'multi_spike'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'spike' } },
      @{ Name = 'multi_tenant_concurrent'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'default' } },
      @{ Name = 'portal_burst'; Script = 'k6/portal_burst.js'; Env = @{} },
      @{ Name = 'login_429'; Script = 'k6/login_429.js'; Env = @{} }
    )
  }
  'all-multi' {
    if (-not $env:SOAK_DURATION) { $env:SOAK_DURATION = '30m' }
    $profiles = @(
      @{ Name = 'multi_smoke'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'smoke' } },
      @{ Name = 'multi_average'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'average' } },
      @{ Name = 'multi_peak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'peak' } },
      @{ Name = 'multi_spike'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'spike' } },
      @{ Name = 'multi_tenant_concurrent'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'default' } },
      @{ Name = 'portal_burst'; Script = 'k6/portal_burst.js'; Env = @{} },
      @{ Name = 'stress'; Script = 'k6/stress.js'; Env = @{} },
      @{ Name = 'multi_soak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'soak' } },
      @{ Name = 'login_429'; Script = 'k6/login_429.js'; Env = @{} }
    )
  }
  'all-multi-prod' {
    # Production-sizing: ~200 VU peak, 30m soak, stress-to-break. Sample docker stats on peak/stress.
    # Capacity runs expect RATE_LIMIT_ENABLED=false; re-enable before login_429 (see prep notes).
    if (-not $env:SOAK_DURATION) { $env:SOAK_DURATION = '30m' }
    if (-not $env:CREATE_ENQUIRY) { $env:CREATE_ENQUIRY = '0' }
    # Default ON for all-multi-prod; set ABORT_ON_HEALTH=0 to disable
    if ($null -eq $env:ABORT_ON_HEALTH -or $env:ABORT_ON_HEALTH -eq '') { $env:ABORT_ON_HEALTH = '1' }
    $script:AbortOnHealth = ($env:ABORT_ON_HEALTH -ne '0')
    $script:AbortAfterHeavy = @('prod_peak', 'portal_burst')
    $portalBurstVus = if ($env:PORTAL_VUS_PER_TENANT) { $env:PORTAL_VUS_PER_TENANT } else { '25' }
    $profiles = @(
      @{ Name = 'multi_smoke'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'smoke' }; Sample = $false },
      @{ Name = 'prod_peak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_peak' }; Sample = $true },
      @{ Name = 'portal_burst'; Script = 'k6/portal_burst.js'; Env = @{ PORTAL_VUS_PER_TENANT = $portalBurstVus; PORTAL_DURATION = '5m' }; Sample = $false },
      @{ Name = 'prod_soak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_soak' }; Sample = $false },
      @{ Name = 'prod_stress'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_stress' }; Sample = $true },
      @{ Name = 'login_429'; Script = 'k6/login_429.js'; Env = @{}; Sample = $false }
    )
    Write-Host "NOTE: For login_429, RATE_LIMIT_ENABLED must be ON."
    Write-Host "Capacity profiles (prod_peak/soak/stress) should run with RATE_LIMIT_ENABLED=false (or raised limits)."
    Write-Host "Re-enable rate limits on crm-api before the final login_429 step if you disabled them for capacity."
    if ($script:AbortOnHealth) {
      Write-Host "ABORT_ON_HEALTH=1: after prod_peak/portal_burst, skip remaining capacity profiles if /api/health/ready is not ready."
    }
  }
  'multi' {
    $profiles = @(
      @{ Name = 'multi_tenant_concurrent'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'default' } }
    )
  }
  'multi_smoke' {
    $profiles = @(@{ Name = 'multi_smoke'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'smoke' } })
  }
  'multi_average' {
    $profiles = @(@{ Name = 'multi_average'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'average' } })
  }
  'multi_peak' {
    $profiles = @(@{ Name = 'multi_peak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'peak' } })
  }
  'multi_spike' {
    $profiles = @(@{ Name = 'multi_spike'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'spike' } })
  }
  'multi_soak' {
    if (-not $env:SOAK_DURATION) { $env:SOAK_DURATION = '30m' }
    $profiles = @(@{ Name = 'multi_soak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'soak' } })
  }
  'prod_peak' {
    $profiles = @(@{ Name = 'prod_peak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_peak' }; Sample = $true })
  }
  'prod_soak' {
    if (-not $env:SOAK_DURATION) { $env:SOAK_DURATION = '30m' }
    $profiles = @(@{ Name = 'prod_soak'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_soak' } })
  }
  'prod_stress' {
    $profiles = @(@{ Name = 'prod_stress'; Script = 'k6/multi_tenant_concurrent.js'; Env = @{ MULTI_PROFILE = 'prod_stress' }; Sample = $true })
  }
  'portal_burst' {
    $profiles = @(@{ Name = 'portal_burst'; Script = 'k6/portal_burst.js'; Env = @{} })
  }
  default {
    $profiles = @(@{ Name = $Profile; Script = "k6/$Profile.js"; Env = @{} })
  }
}

$abortCapacity = $false
foreach ($p in $profiles) {
  if ($abortCapacity -and ($p.Name -in @('prod_soak', 'prod_stress'))) {
    Write-Warning "Skipping $($p.Name) (health abort after heavy profile)."
    $failed += 1
    continue
  }
  $sample = $false
  if ($p.ContainsKey('Sample') -and $p.Sample) { $sample = $true }
  elseif ($p.Name -in @('prod_peak', 'prod_stress')) { $sample = $true }
  $code = Invoke-K6 -Name $p.Name -Script $p.Script -ExtraEnv $p.Env -SampleResources:$sample
  if ($code -ne 0) { $failed += 1 }

  if ($script:AbortOnHealth -and ($p.Name -in $script:AbortAfterHeavy)) {
    $ok = Invoke-HealthGate -Strict
    if (-not $ok) {
      Write-Warning "ABORT: /api/health/ready not ready after $($p.Name). Skipping remaining capacity profiles (prod_soak/prod_stress)."
      $abortCapacity = $true
      $failed += 1
    }
  }
}

# Generate report if node available
$gen = Join-Path $PSScriptRoot 'generate-report.mjs'
if (Test-Path $gen) {
  Write-Host "Generating report..."
  node $gen --dir $OutDir --stamp $stamp
}

$latest = Join-Path $ReportsRoot 'latest'
New-Item -ItemType Directory -Force -Path $latest | Out-Null
Copy-Item -Force (Join-Path $OutDir '*') $latest -ErrorAction SilentlyContinue
$rootSummary = Join-Path $ReportsRoot 'overall-summary.html'
if (Test-Path (Join-Path $OutDir 'overall-summary.html')) {
  Copy-Item -Force (Join-Path $OutDir 'overall-summary.html') $rootSummary
}

Write-Host "Done. Failed profiles: $failed / $($profiles.Count)"
Write-Host "Reports: $OutDir"
if ($failed -gt 0) { exit 1 }
exit 0
