# Procedure — Backup restore drill

**Related policy:** [../policies/business-continuity-backup-policy.md](../policies/business-continuity-backup-policy.md)  
**Runbook:** [../../backup-restore.md](../../backup-restore.md)  
**Evidence drop:** [../evidence/backup-drills/](../evidence/backup-drills/)

## Frequency

Monthly (default), or per customer contract.

## Steps

1. Confirm latest successful Postgres dump (or managed snapshot) identity/timestamp.
2. Provision a **disposable** Postgres instance (never overwrite production).
3. Restore dump (`pg_restore` or provider restore-to-new).
4. Point a staging API at the restore DB; smoke:
   - `/api/health/ready`
   - Login + list clients for one tenant
   - Optional: `pytest` multitenancy tests against restore
5. Record in [../../backup-restore.md](../../backup-restore.md) drill table **and** copy a dated note to `evidence/backup-drills/YYYY-MM-DD.md`:

```markdown
# Restore drill YYYY-MM-DD
Operator: 
Dump / snapshot id: 
RPO observed: 
RTO observed: 
Result: pass / fail
Notes: 
```

6. Destroy disposable environment; confirm no residual customer data on shared hosts.
