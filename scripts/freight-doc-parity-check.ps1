#Requires -Version 5.1
<#
.SYNOPSIS
  Smoke-check staff vs portal freight PDF downloads for one invoice (parity gate).

.EXAMPLE
  .\scripts\freight-doc-parity-check.ps1 -BaseUrl https://bravo.exphosted.com:8443 `
    -InvoiceId '<uuid>' -StaffCookieJar .tmp-staff.txt -PortalCookieJar .tmp-portal.txt
#>
param(
  [Parameter(Mandatory = $true)][string]$BaseUrl,
  [Parameter(Mandatory = $true)][string]$InvoiceId,
  [Parameter(Mandatory = $true)][string]$StaffCookieJar,
  [Parameter(Mandatory = $true)][string]$PortalCookieJar,
  [string]$OutDir = ".\sample_pdfs\parity-check"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$BaseUrl = $BaseUrl.TrimEnd("/")

function Show-Info([string]$Path, [string]$Label) {
  if (-not (Test-Path $Path)) {
    Write-Host "$Label MISSING"
    return
  }
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $magic = if ($bytes.Length -ge 4) {
    [System.Text.Encoding]::ASCII.GetString($bytes[0..3])
  } else { "?" }
  Write-Host ("{0,-18} size={1,8} magic={2}" -f $Label, $bytes.Length, $magic)
}

$pairs = @(
  @{ Kind = "invoice"; Staff = "/api/invoices/$InvoiceId/documents/invoice?format=pdf"; Portal = "/api/portal/invoices/$InvoiceId/documents/invoice?format=pdf" },
  @{ Kind = "bl"; Staff = "/api/invoices/$InvoiceId/documents/bl?format=pdf"; Portal = "/api/portal/invoices/$InvoiceId/documents/bl?format=pdf" },
  @{ Kind = "awb"; Staff = "/api/invoices/$InvoiceId/documents/awb?format=pdf"; Portal = "/api/portal/invoices/$InvoiceId/documents/awb?format=pdf" },
  @{ Kind = "cmr"; Staff = "/api/invoices/$InvoiceId/documents/cmr?format=pdf"; Portal = "/api/portal/invoices/$InvoiceId/documents/cmr?format=pdf" }
)

foreach ($p in $pairs) {
  Write-Host "`n=== $($p.Kind) ==="
  $staffPath = Join-Path $OutDir "staff-$($p.Kind).pdf"
  $portalPath = Join-Path $OutDir "portal-$($p.Kind).pdf"
  $sc = & curl.exe -sk -b $StaffCookieJar -o $staffPath -w "%{http_code}" "$BaseUrl$($p.Staff)"
  $pc = & curl.exe -sk -b $PortalCookieJar -o $portalPath -w "%{http_code}" "$BaseUrl$($p.Portal)"
  Write-Host "staff HTTP $sc | portal HTTP $pc"
  Show-Info $staffPath "staff-$($p.Kind)"
  Show-Info $portalPath "portal-$($p.Kind)"
  if ((Test-Path $staffPath) -and (Test-Path $portalPath)) {
    $ss = (Get-Item $staffPath).Length
    $ps = (Get-Item $portalPath).Length
    $delta = [Math]::Abs($ss - $ps)
    if ($sc -eq "200" -and $pc -eq "200" -and $ss -gt 2000 -and $ps -gt 2000 -and $delta -lt 4096) {
      Write-Host "PARITY OK (size delta $delta bytes)"
    } else {
      Write-Host "PARITY CHECK REVIEW (size delta $delta bytes)"
    }
  }
}

Write-Host "`nDone. Files in $OutDir"
