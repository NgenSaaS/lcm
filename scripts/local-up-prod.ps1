# Run the Logistics CRM in PRODUCTION MODE on this machine (Docker Desktop, Windows PowerShell).
# Same images and settings as production (ENVIRONMENT=production, release build, nginx + TLS,
# PgBouncer, workers); differences are only local hostnames, the :8443 port and the mkcert certificate.
#
#   powershell -ExecutionPolicy Bypass -File scripts\local-up-prod.ps1           # build + start + seed
#   powershell -ExecutionPolicy Bypass -File scripts\local-up-prod.ps1 -NoSeed   # skip demo data
#   powershell -ExecutionPolicy Bypass -File scripts\local-up-prod.ps1 -Down     # stop (data kept)
#
# Uses .env.prod.local (gitignored). Missing local secrets are generated and appended to it once.
param([switch]$NoSeed, [switch]$Down)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

$envFile = '.env.prod.local'
$compose = @('compose', '-f', 'docker-compose.prod.yml', '-f', 'docker-compose.prod.local.yml',
             '--env-file', $envFile, '-p', 'lcm-prod')

$dockerOk = $false
try { docker info --format '{{.ServerVersion}}' 2>$null | Out-Null; $dockerOk = ($LASTEXITCODE -eq 0) } catch { }
if (-not $dockerOk) { Write-Error 'Docker Desktop is not running. Start it, wait until it says "Engine running", then re-run.'; exit 1 }

if ($Down) { docker @compose --profile leads down; exit $LASTEXITCODE }

# ---- 1. env file + local secrets ------------------------------------------------------------
if (-not (Test-Path $envFile)) {
  Copy-Item '.env.prod.local.example' $envFile
  Write-Host "Created $envFile from the example." -ForegroundColor Yellow
}
function Read-EnvFile([string]$path) {
  $h = @{}
  foreach ($line in Get-Content -Encoding UTF8 $path) {
    $l = $line.Trim().TrimStart([char]0xFEFF)
    if ($l -eq '' -or $l.StartsWith('#') -or -not $l.Contains('=')) { continue }
    $i = $l.IndexOf('='); $h[$l.Substring(0, $i).Trim()] = $l.Substring($i + 1).Trim()
  }
  return $h
}
function New-Secret([int]$n) {
  $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $bytes = New-Object byte[] $n
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}
# Meets the password policy (12+, upper case, digit, symbol); no '#' or '$' (env-file safe).
function New-Password { 'Lcm-' + (New-Secret 14) + '-7' }

$cfg = Read-EnvFile $envFile
$root = if ($cfg['ROOT_DOMAIN']) { $cfg['ROOT_DOMAIN'] } else { 'exphosted.com' }
$port = if ($cfg['WEB_HTTPS_PORT']) { $cfg['WEB_HTTPS_PORT'] } else { '8443' }
$wanted = [ordered]@{
  'SETTINGS_ENCRYPTION_KEY'    = { New-Secret 48 }
  'INTERNAL_API_SECRET'        = { New-Secret 48 }
  'LEAD_INGEST_WEBHOOK_TOKEN'  = { New-Secret 32 }
  'LEAD_INGEST_ADMIN_TOKEN'    = { New-Secret 32 }
  'PLATFORM_ADMIN_PASSWORD'    = { New-Password }
  'DEMO_TENANT_ADMIN_PASSWORD' = { New-Password }
  'DEMO_STAFF_PASSWORD'        = { New-Password }
  'DEMO_PORTAL_PASSWORD'       = { New-Password }
  'APP_PUBLIC_URL'             = { "https://alpha.$root`:$port" }
  # Restricted (non-superuser) database login for the app; provisioned by the API's migration step.
  'DB_APP_PASSWORD'            = { New-Secret 32 }
  'DB_RUNTIME_USER'            = { 'lcm_api' }
  'DB_RUNTIME_PASSWORD'        = { (Read-EnvFile $envFile)['DB_APP_PASSWORD'] }
}
$added = @()
foreach ($k in $wanted.Keys) {
  if (-not $cfg[$k]) {
    $v = & $wanted[$k]
    [IO.File]::AppendAllText((Resolve-Path $envFile).Path, "`r`n$k=$v", (New-Object Text.UTF8Encoding($false)))
    $added += $k
  }
}
if ($added) { Write-Host ("Generated local values in ${envFile}: " + ($added -join ', ')) -ForegroundColor Yellow }
$cfg = Read-EnvFile $envFile
foreach ($k in 'POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'JWT_SECRET') {
  if (-not $cfg[$k]) { Write-Error "$k is empty in $envFile - set it, then re-run."; exit 1 }
}

# ---- 2. TLS certificate -----------------------------------------------------------------------
$certDir = 'docker\certs\local'
if (-not (Test-Path "$certDir\fullchain.pem") -or -not (Test-Path "$certDir\privkey.pem")) {
  $src = Get-ChildItem 'docker\certs' -Recurse -Filter "_wildcard.$root*.pem" -ErrorAction SilentlyContinue |
         Where-Object { $_.Name -notlike '*-key.pem' } | Select-Object -First 1
  if ($src) {
    New-Item -ItemType Directory -Force $certDir | Out-Null
    Copy-Item $src.FullName "$certDir\fullchain.pem"
    Copy-Item ($src.FullName -replace '\.pem$', '-key.pem') "$certDir\privkey.pem"
    Write-Host "Using certificate $($src.Name)" -ForegroundColor Yellow
  } else {
    Write-Error "No certificate in $certDir. Create one:  mkcert -install ; mkcert -cert-file $certDir\fullchain.pem -key-file $certDir\privkey.pem `"*.$root`" $root"
    exit 1
  }
}

# ---- 3. hosts file ----------------------------------------------------------------------------
$names = @($root) + (@('alpha', 'bravo', 'charlie', 'platform', 'lcm', 'default') | ForEach-Object { "$_.$root" })
$hosts = Get-Content "$env:SystemRoot\System32\drivers\etc\hosts" -ErrorAction SilentlyContinue
$missing = $names | Where-Object { $n = $_; -not ($hosts | Where-Object { $_ -match "^\s*127\.0\.0\.1\s.*(\s|^)$([regex]::Escape($n))(\s|$)" }) }
if ($missing) {
  Write-Host ''
  Write-Host 'Add these lines to C:\Windows\System32\drivers\etc\hosts (Notepad -> Run as administrator):' -ForegroundColor Yellow
  $missing | ForEach-Object { Write-Host "  127.0.0.1 $_" }
  Write-Host 'Continuing; the pages will not open until they are added.' -ForegroundColor Yellow
  Write-Host ''
}

# ---- 4. ports ---------------------------------------------------------------------------------
foreach ($p in 80, [int]$port) {
  $busy = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
          Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName -notmatch 'docker|wslrelay|com.docker' }
  if ($busy) { Write-Error "Port $p is already in use by another program (IIS/Apache/Skype?). Free it or change WEB_HTTPS_PORT."; exit 1 }
}

# ---- 5. lead-ingest needs a real AI key in production mode -----------------------------------
$profiles = @()
if ($cfg['ANTHROPIC_API_KEY'] -or $cfg['OPENAI_API_KEY']) {
  $profiles = @('--profile', 'leads')
  if (-not $cfg['ANTHROPIC_API_KEY']) { $env:LLM_PROVIDER = 'openai' }
  elseif (-not $cfg['OPENAI_API_KEY']) { $env:LLM_FALLBACK_PROVIDER = 'claude' }
} else {
  Write-Host 'lead-ingest skipped: set ANTHROPIC_API_KEY and/or OPENAI_API_KEY in .env.prod.local to run it.' -ForegroundColor Yellow
}

# ---- 6. build + start -------------------------------------------------------------------------
$env:DOCKER_BUILDKIT = '1'
Write-Host '==> Building release images and starting containers (first build takes 15-30 minutes)...' -ForegroundColor Cyan
docker @compose @profiles up -d --build
if ($LASTEXITCODE -ne 0) { Write-Error 'docker compose up failed - see the output above.'; exit 1 }

Write-Host '==> Waiting for the API (runs database migrations on first start)...' -ForegroundColor Cyan
$deadline = (Get-Date).AddMinutes(6)
do {
  Start-Sleep -Seconds 5
  try { $ok = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost/api/health).StatusCode -eq 200 } catch { $ok = $false }
} until ($ok -or (Get-Date) -gt $deadline)
if (-not $ok) { Write-Error "API did not become healthy. Check: docker $($compose -join ' ') logs api"; exit 1 }

if (-not $NoSeed) {
  Write-Host '==> Seeding demo workspaces (alpha, bravo, charlie)...' -ForegroundColor Cyan
  docker @compose --profile seed run --rm demo-seed
  if ($LASTEXITCODE -ne 0) { Write-Error 'Demo seed failed - see the output above.'; exit 1 }
}

$base = "https://alpha.$root`:$port"
$platformEmail = if ($cfg['PLATFORM_ADMIN_EMAIL']) { $cfg['PLATFORM_ADMIN_EMAIL'] } else { 'reachpraburaj@gmail.com' }
Write-Host ''
Write-Host 'Ready (production mode):' -ForegroundColor Green
Write-Host "  Web app        $base   (also bravo / charlie)"
Write-Host "  Platform       https://$root`:$port   $platformEmail / $($cfg['PLATFORM_ADMIN_PASSWORD'])"
Write-Host "  Admin          admin@alpha.demo / $($cfg['DEMO_TENANT_ADMIN_PASSWORD'])"
Write-Host "  Sales          sales@alpha.demo / $($cfg['DEMO_STAFF_PASSWORD'])"
Write-Host "  Client portal  portal@alpha.demo / $($cfg['DEMO_PORTAL_PASSWORD'])"
Write-Host "  Logs           docker $($compose -join ' ') logs -f api"
Write-Host "  Stop           scripts\local-up-prod.cmd -Down"
Write-Host '  API docs are off in production mode. Passwords live in .env.prod.local.'
