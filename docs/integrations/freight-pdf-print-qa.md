# Freight PDF print QA

**Scope:** India freight-forwarder tax invoice (GST **print** compliance) + house MTD/BL + **IATA Neutral AWB** + **CMR Convention** faces.  
**Production renderer:** Rust [`lcm-documents`](../../backend-rs/crates/lcm-documents) → WeasyPrint (`WEASYPRINT_SERVICE_URL`), shared by staff (`crm-api`) and portal (`portal-api`).  
**Not covered:** GST e-invoice IRN/QR (IRP), airline e-AWB filing / CASS stock, networked e-CMR.

## Standards

| Area | Expectation |
|------|-------------|
| Invoice (1A) | Letterhead with `GSTIN:` + `BANK:`; company logo preferred; IGST vs CGST+SGST; SAC on lines; e-Invoice labeled “not generated”; no “configure in Settings” bank placeholder when branding seeded |
| A4 chrome | ~10 mm margins; `Page X of Y`; invoice continuation header |
| BL | House MTD ORIGINAL + COPY + standard conditions |
| AWB (2B) | Dedicated Neutral AWB grid (not BL label-swap); copies Original 3 / Original 1 / Copy 4; Montreal notice; facsimile disclaimer |
| CMR (2B) | Numbered boxes 1–24; four copies; CMR Convention notice; facsimile disclaimer |
| Demo tenants | India-style branding + valid GSTINs + sample AWB `020-12345675` on Alpha air shipment |

## Unit tests

```powershell
cd D:\logistics-crm\backend-rs
cargo test -p lcm-documents --lib
```

## Refresh demo branding / fixtures

After deploy, re-seed (or bump triggers refresh of branding even when “already installed”):

```powershell
# Example: platform/admin seed-replace for alpha, or Python:
# seed_demo_data(db, replace=True) inside tenant context
```

Branding is also applied on first provision via `ensure_tenant_settings` + `demo_branding.py`.

## Live staff = portal parity

```powershell
.\scripts\freight-doc-parity-check.ps1 -BaseUrl https://alpha.exphosted.com:8443 `
  -InvoiceId '<uuid>' -StaffCookieJar .tmp-staff.txt -PortalCookieJar .tmp-portal.txt
```

Eye-check after rebuild (**always restart `web`** with api/portal-api to avoid stale nginx upstreams):

1. Invoice shows company GSTIN + bank lines; tax regime IGST or CGST+SGST; SAC column  
2. AWB PDF is Neutral grid with AWB number (not “MTD/BL” legalese)  
3. CMR PDF has boxes 1–24 and four copy banners  
4. BL remains house MTD with terms appendix  

## Settings tip

```
Your Forwarding Co Pvt Ltd
Address line
GSTIN: 27AAAAA0000A1Z2
BANK:
HDFC Bank A/c …
IFSC: …
```

Set **company logo** under Settings → Branding (Rust API now persists `companyLogoUrl` + `documentHeader`).
