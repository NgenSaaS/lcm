# Business continuity and backup policy

**Owner:** Operations  
**Review cycle:** Annual  
**Approval:** Name ________ Date ________  

## 1. Purpose

Maintain the ability to recover LCM customer data and restore service after loss or prolonged outage.

## 2. Objectives

| Metric | Target (default) |
|--------|------------------|
| RPO | ≤ 24 hours |
| RTO | ≤ 4 hours |

Targets may be tightened by customer contract.

## 3. Policy statements

1. PostgreSQL is backed up on a defined schedule (nightly dump or managed backup). Script pattern: [`scripts/backup-postgres.sh`](../../../scripts/backup-postgres.sh); runbook: [../../backup-restore.md](../../backup-restore.md).
2. Upload volumes used for imports are snapshotted or synced on a comparable schedule.
3. Secrets are backed up offline/securely separate from application git.
4. Redis may be treated as rebuildable (cache/denylist/queues) unless forensics require a dump.
5. A **restore drill** is performed at least **monthly** (or per contract) and logged per [../procedures/backup-restore-drill-procedure.md](../procedures/backup-restore-drill-procedure.md).
6. Production deploys involving risky migrations verify backup currency first.

## 4. Related documents

- [../../backup-restore.md](../../backup-restore.md)
- [../control-matrix.md](../control-matrix.md) (CC9.3, A1)
- `../evidence/backup-drills/`
