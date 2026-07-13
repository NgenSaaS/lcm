# SOC 2 Evidence Checklist

Use this checklist during the **Type II observation period**. Store artifacts in a secure evidence repository (not in git).

## Organization

- [ ] Information Security Policy (approved, dated)
- [ ] Acceptable Use Policy
- [ ] Incident Response Plan + last tabletop exercise notes
- [ ] Business Continuity / Backup & Recovery runbook
- [ ] Vendor list with risk tier (Brevo, hosting provider, Docker Hub)

## Access control

- [ ] User provisioning / deprovisioning tickets (sample per quarter)
- [ ] Quarterly access review sign-off (CRM admin + boss roles)
- [ ] SSO configuration screenshot / IdP app registration
- [ ] List of super-admin accounts (`is_super_user`)

## Application

- [ ] CI pipeline logs (GitHub Actions) — sample per release
- [ ] Penetration test executive summary (annual)
- [ ] Dependency scan reports (npm audit / pip audit)
- [ ] Production env var review (no secrets in git; JWT rotated)
- [ ] Export sample `audit_logs` for auditor (CSV / JSON)

## Infrastructure

- [ ] TLS certificate expiry monitoring
- [ ] Postgres backup schedule + successful restore test log
- [ ] Server patch / OS update records
- [ ] Firewall / security group rules for VPS
- [ ] nginx access logs retention policy

## Availability

- [ ] Uptime monitoring alerts (optional: UptimeRobot, Pingdom)
- [ ] Incident tickets for outages during observation window
- [ ] Docker compose / deploy runbook (`docs/deployment-docker-hub-vps.md`)

## Customer trust

- [ ] Trust Center page or security FAQ for prospects
- [ ] Standard security questionnaire responses
- [ ] Process for sharing SOC 2 report under NDA

## Observation log

| Month | Reviewer | Notes |
|-------|----------|-------|
| | | |
