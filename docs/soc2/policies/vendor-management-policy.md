# Vendor management policy

**Owner:** Operations / Counsel  
**Review cycle:** Annual (inventory quarterly)  
**Approval:** Name ________ Date ________  

## 1. Purpose

Manage risks from third parties that process, store, or transmit LCM customer data or that are material to service delivery.

## 2. Scope

Subprocessors and critical SaaS dependencies (hosting, database, email, billing, monitoring, CI).

## 3. Policy statements

1. An inventory of subprocessors is maintained in [../../legal/subprocessors.md](../../legal/subprocessors.md) and kept current.
2. New subprocessors that process personal data require management awareness and DPA/customer notice per [../../legal/dpa.md](../../legal/dpa.md).
3. Vendors are reviewed at least annually for security posture (SOC reports, DPAs, or equivalent) proportionate to risk.
4. Credentials for vendors are stored in a secret manager / secure vault — not in source control.
5. Offboarding a vendor includes key rotation and inventory update.

## 4. Related documents

- [../../legal/subprocessors.md](../../legal/subprocessors.md)
- [../../legal/dpa.md](../../legal/dpa.md)
- [../control-matrix.md](../control-matrix.md) (CC3.2, CC9.1)
