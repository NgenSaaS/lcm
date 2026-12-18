# Data classification and retention policy

**Owner:** Engineering / Counsel  
**Review cycle:** Annual  
**Approval:** Name ________ Date ________  

## 1. Purpose

Classify LCM data and define handling and retention expectations so confidentiality and customer rights obligations can be met.

## 2. Classification

| Class | Examples | Handling |
|-------|----------|----------|
| **Restricted** | Password hashes, MFA secrets, API keys, webhook secrets, encryption keys | No plaintext in logs; encrypt at rest when supported; least privilege |
| **Confidential** | Customer CRM data (clients, invoices, documents), portal PII | Tenant isolation; RBAC; TLS in transit |
| **Internal** | Audit logs, operational metrics, non-public runbooks | Restrict to operators |
| **Public** | Marketing site, public legal summaries intended for publication | No customer secrets |

## 3. Policy statements

1. Production customer data is **Confidential** (or Restricted for secrets).
2. Retention of active tenant data continues while the tenant is active unless otherwise agreed in the DPA/contract.
3. Privacy export and deletion workflows shall be available to authorized roles (see application trust/privacy features); legal hold on a tenant blocks destructive deletion until cleared.
4. Backups inherit Confidential classification and are access-restricted.
5. Log retention defaults follow infrastructure provider limits unless a longer period is configured; logs must not intentionally store raw passwords or full payment card data (LCM is not a card vault — payment processors handle PAN).

## 4. Related documents

- [../../legal/privacy.md](../../legal/privacy.md)
- [../../legal/dpa.md](../../legal/dpa.md)
- [../control-matrix.md](../control-matrix.md) (C1)
- Business continuity / backup policy
