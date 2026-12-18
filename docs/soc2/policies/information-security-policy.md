# Information security policy

**Owner:** Engineering lead / Management  
**Review cycle:** Annual or after material architecture change  
**Approval:** Name ________ Date ________  

## 1. Purpose

Establish management direction for protecting the confidentiality, integrity, and availability of the Logistics CRM (LCM) system and customer data.

## 2. Scope

All personnel, contractors, and systems involved in developing, operating, or supporting LCM production and production-posture staging environments that process customer data.

## 3. Policy statements

1. LCM shall maintain documented security controls aligned to SOC 2 Security Trust Services Criteria (see [../control-matrix.md](../control-matrix.md)).
2. Production systems shall follow [../../pilot-production-checklist.md](../../pilot-production-checklist.md) (TLS, strong secrets, Redis healthy, docs disabled, etc.).
3. Security incidents shall be handled per the incident response policy and [../../support-severity.md](../../support-severity.md).
4. Vendors processing customer data shall appear in [../../legal/subprocessors.md](../../legal/subprocessors.md).
5. No marketing claim of SOC 2 attestation shall be made until an independent examination report exists.
6. Exceptions require documented management approval and compensating controls.

## 4. Roles

| Role | Responsibility |
|------|----------------|
| Management | Approve this policy; resource security work |
| Engineering | Design and implement controls; maintain system description |
| Operations | Operate production posture; collect evidence |
| Counsel | Review legal/privacy implications |

## 5. Related documents

- [../system-description.md](../system-description.md)
- [../../security-overview.md](../../security-overview.md)
- All policies in this directory

## 6. Exceptions

Document in `evidence/change-tickets/` with owner, expiry, and compensating control.
