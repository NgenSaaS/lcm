# Transport modes vs “SEA-friendly” — analysis report

**Date:** 2026-07-28  
**Scope:** Documentation language vs product support for Air / Sea / Road / Multimodal.

## Executive verdict

**“SEA-friendly” in market docs almost always means Southeast Asia (GTM region), not sea freight.**  
**Product intent and data model do support Air / Sea / Road / Multimodal**, but **implementation and UX were sea-biased**, and **multimodal is commercial-form deep, not true multi-leg ops**.

If someone reads “India/SEA-friendly” as “built for sea freight,” that is a **wording collision**, not an accurate product claim.

## Naming collision

| Context | “SEA” means |
|---------|-------------|
| Market readiness / GTM | **Southeast Asia** |
| Enquiry UI banners (historically `SEA · FCL`) | Sea freight mode |
| Code / lookups | `service_type_code = "sea"` (never `"ocean"`) |

Prefer spelling **Southeast Asia** on first use in GTM copy, and **Sea** (not SEA) for freight mode labels.

## Product model (code)

Canonical service types: `air`, `sea`, `road`, `multimodal` (`backend/app/lookup_data.py`).

Mode lives on **enquiries**. Quotations / invoices inherit via linkage. Shipments store `service_type_code` for reporting when created from an invoice.

**Multimodal** = combined mode-detail panels on one enquiry (not a multi-leg TMS). True multimodal ops / job centre remains an explicit gap vs FFMS competitors.

## Honest product sentence

*CRM for India / Southeast Asia SME forwarders with Air / Sea / Road / Multimodal enquiry fields; strongest document path historically sea FCL/LCL; multimodal is combined commercial details, not multi-leg ops.*

## Remediation in product

1. Clarify Southeast Asia wording in market docs and mockups (`Sea · FCL`).
2. Road / multimodal enquiry templates and Quick Enquiry multimodal.
3. Air modes in multimodal mode options; neutral Origin/Destination labels when not sea.
4. Invoice variants for road / multimodal; AWB / CMR transport document kinds; multimodal compliance checklist (not coerced to sea only).
5. Persist service mode on shipment rows.

## Related

- [market-readiness-report.md](market-readiness-report.md) §2.3 beachhead
- [market-readiness-report.html](market-readiness-report.html) CORVI comparison (multimodal ops = gap)
- [integrations/freight-pdf-print-qa.md](integrations/freight-pdf-print-qa.md) — invoice / BL / AWB / CMR print QA and sample regeneration
