# Accounting connector audit sample (SOC 2 prep)

**Date:** 2026-07-28  
**Control theme:** CC7 / change + access (connector configuration)  
**Not an attestation.**

Sample actions recorded via `record_audit`:

- `accounting.settings_updated`
- `accounting.oauth_connected`
- `accounting.oauth_disconnected`

Evidence locations:

- Application audit log (`audit_events`)
- Outbox dead-letter UI `/accounting/settings`
- This note under `docs/soc2/evidence/vuln-scans/` or change-tickets when filing a release

Redact realm/org ids in customer-facing diligence packs if needed.
