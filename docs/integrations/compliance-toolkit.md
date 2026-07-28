# Compliance toolkit (VAS)

Tenant-togglable helpers for day-to-day trade compliance work **before or without** a CHA filing product. This is **not** native ICEGATE / ACS filing and does not claim CORVI parity.

## Module

- Code: `compliance_toolkit` (depends on `enquiries`)
- Gate: APIs return `403` with `module_disabled:compliance_toolkit` when off
- Nav: **Compliance** (next to Customs)
- Optional: `customs_partner` — “Apply to customs job” fills `docChecklist` on a job (creates one from the enquiry if needed)

## Tools

| Tool | Where |
|------|--------|
| GSTIN / IEC validators | Client form, enquiry GST field, Compliance hub; soft warnings by default |
| Strict validation | Settings → Compliance toolkit (`ui_settings.strict_compliance_validation`) — blocks save when IDs are invalid |
| HS code helper | Local sample catalog (`backend/data/hs_codes_sample.json`); enquiry typeahead + hub search |
| Document readiness | Direction × mode matrix; enquiry view card |
| DG prompts | When enquiry `dangerousGoods`; UN + IMO/IATA + MSDS reminders |
| Compliance pack PDF | Enquiry view / API download |

## Staff APIs

Prefix: `/api/compliance` (JWT / cookie session).

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/validate` | GSTIN + IEC check; returns `strict` / `blocksSave` |
| GET | `/hs-codes?q=` | Local HS search |
| GET | `/readiness?direction=&mode=&dangerousGoods=` | Doc matrix |
| GET | `/enquiries/{id}/readiness` | Matrix + DG prompts for enquiry |
| POST | `/enquiries/{id}/apply-checklist` | Merge matrix into customs job checklist (`jobId` optional) |
| GET | `/enquiries/{id}/pack.pdf` | One-click compliance pack PDF |

## Explicit non-goals

- ICEGATE credentials, BE/SB XML, duty calculator
- Live DGFT / e-Sanchit / denied-party screening
- Certified trade-compliance or CORVI-class filing

See also: [customs-partner.md](./customs-partner.md) for partner-led filing handoff.
