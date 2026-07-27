# SOC 2 readiness (deal-gated)

Only open the full examination workstream when a **named deal** requires it.

**Attestation:** **None.** Do not claim SOC 2 or display badges until an independent report exists.

**Document pack:** [`soc2/README.md`](soc2/README.md) — Type I system description, policies, control matrix, procedures, evidence tree (pen test attach-later).

## Checklist

### Documentation (engineering draft)

- [x] SOC 2 Type I pack drafted under [`docs/soc2/`](soc2/) (27 Jul 2026)
- [x] Control matrix maps CC1–CC9 (+ Availability / Confidentiality)
- [x] Evidence folder structure created (`soc2/evidence/`)
- [x] Pen test placeholder (`soc2/evidence/pentest/`)

### Still required before examination / customer claims

- [ ] Policies reviewed and approved by counsel / management (`soc2/evidence/policies-approvals/`)
- [ ] Access review calendar started (quarterly procedure)
- [ ] Vendor / subprocessor inventory current ([legal/subprocessors.md](legal/subprocessors.md))
- [ ] Backup restore drills logged ([backup-restore.md](backup-restore.md) + `soc2/evidence/backup-drills/`)
- [ ] Vulnerability management evidence (CI exports / ZAP) filed under `soc2/evidence/vuln-scans/`
- [ ] External pen test report attached under `soc2/evidence/pentest/` + remediations closed for Critical/High
- [ ] Auditor engaged; Type I examination period set

## Related

- [security-overview.md](security-overview.md) · [security-faq.md](security-faq.md) · [security-pentest.md](security-pentest.md)
