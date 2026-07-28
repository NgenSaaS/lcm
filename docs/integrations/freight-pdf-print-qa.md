# Freight PDF print QA

**Scope:** India freight-forwarder tax invoice + house MTD/BL / AWB / CMR.  
**Renderer:** PyMuPDF print layout ([`pdf_print_layout.py`](../../backend/app/services/pdf_print_layout.py)), cloned from house templates in `backend/app/document_templates/`.  
**Not covered:** Full IATA AWB / CMR Convention forms, e-invoice IRN/QR graphics.

Visual gold:

- `invoice_sea_export.pdf` / `invoice_air_export.pdf`
- `bl_template.pdf` (pages 1–2 form; page 3 terms)

WeasyPrint/Story HTML path is **not** required for production print QA (`PDF_ENGINE=auto` → print layout).

## Regenerate samples

```powershell
cd D:\logistics-crm\backend
$env:PDF_ENGINE="auto"
python scripts/generate_sample_freight_pdfs.py -o sample_pdfs/print-verify
```

Live alpha (inside `lcm-prod` API):

```powershell
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod exec -T api python scripts/generate_sample_freight_pdfs.py -o /tmp/print-verify --live-alpha
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod cp api:/tmp/print-verify/. ./backend/sample_pdfs/print-verify/
```

## Eye-check checklist

1. **Invoice** — letterhead, centered TAX INVOICE, left Bill to/Shipper/Consignee, right meta fields, **one continuous particulars table** filling the page, totals/bank/signatory bottom-anchored on the last page.
2. **Full page** — single-item and multipage invoices both fill ~full A4 (not ~60% blank); empty line slots stay inside the table frame.
3. **No border breaks** — line grid is one outer frame + column rules (not stacked per-row boxes that break across pages).
4. **Margins** — ~10 mm; no right-edge clip on A4.
5. **Multipage** — page 1 full header; continuation pages show “TAX INVOICE (continued)”; `Page X of Y`; totals only on last page.
6. **Tax** — IGST vs CGST+SGST column headers.
7. **BL** — looks like house MTD: doc no + ORIGINAL/COPY, party panels, routing, goods, signature; terms appendix when `bl_template.pdf` present.

## Settings tip

Document header:

```
Your Forwarding Co Pvt Ltd
Address line
GSTIN: 27AAAAA0000A1Z5
BANK:
HDFC Bank A/c …
IFSC: …
```
