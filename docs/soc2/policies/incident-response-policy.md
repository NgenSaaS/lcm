# Incident response policy

**Owner:** Operations / Engineering  
**Review cycle:** Annual  
**Approval:** Name ________ Date ________  

## 1. Purpose

Detect, respond to, contain, and learn from security and availability incidents affecting LCM or customer data.

## 2. Scope

Production and production-posture staging; suspected cross-tenant exposure; authentication compromise; ransomware/destructive events; prolonged outages.

## 3. Severity

Incidents use the severity model in [../../support-severity.md](../../support-severity.md):

| Level | Examples |
|-------|----------|
| S1 | Full outage; suspected cross-tenant data exposure |
| S2 | Major feature down for a tenant (login, quoting) |
| S3–S4 | Degraded performance; questions |

## 4. Policy statements

1. An **incident owner** is assigned for S1/S2; they coordinate engineering, communications, and evidence preservation.
2. Suspected isolation breach: preserve logs, consider tenant suspend via platform controls, escalate as S1.
3. Customers are notified when required by contract/DPA or when their data confidentiality/availability is materially impacted.
4. Post-incident review for S1 (and S2 when material) within 10 business days; actions tracked to completion.
5. Do not discuss production customer incidents in public GitHub issues.

## 5. Related documents

- [../../support-severity.md](../../support-severity.md)
- [../control-matrix.md](../control-matrix.md) (CC7)
- Audit / logging evidence under `../evidence/logging-monitoring/`
