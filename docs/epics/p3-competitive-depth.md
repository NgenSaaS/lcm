# Epic P3 — Competitive depth (demand-gated)

**Status:** Not started. Implement **only** after pilot win/loss evidence (see market-readiness report §12).  
**Horizon:** ~4–8 months if evidence supports.

## Default order (if evidence is even)

1. **Email-to-enquiry** — Brevo inbound or IMAP; draft enquiry review queue; link source MIME
2. **Quote assist** — template / prior-quote suggestions with provenance; no silent auto-send
3. **Tracking connector** — 1–2 carriers → normalize into `Shipment` timeline
4. **Portal docs/notifications** — PDF download + milestone email prefs
5. **Accounting export** — CSV/API to region-preferred GL (Tally/QuickBooks) after ICP confirmation
6. **Regional tax/docs** — GST helpers only with counsel for chosen geography

## Explicit non-goals
WMS, customs suite, statutory GL, CargoWise/Magaya feature parity.

## Exit criteria
At least one depth feature shipped that maps to a documented lost-deal or expansion reason; others stay backlog.
