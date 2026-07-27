# Backup and restore

## What to back up

| Asset | Location | Notes |
|-------|----------|-------|
| PostgreSQL | primary volume / managed DB | All tenants, RLS does not replace backups |
| Upload files | `uploads/` (import jobs, etc.) | Paths are tenant-prefixed under imports |
| Secrets | `.env` / secret manager | Never commit; store offline copy securely |
| Redis | Optional | Cache/denylist/queue — rebuildable; dump only if needed for forensics |

## Nightly Postgres dump (example)

On the VPS or backup host (adjust paths/user):

```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT_DIR=${BACKUP_DIR:-/var/backups/lcm}
mkdir -p "$OUT_DIR"
# Via docker compose exec or local pg_dump:
docker compose -f docker-compose.deploy.yml exec -T postgres \
  pg_dump -U logistics -Fc logistics > "$OUT_DIR/logistics-$STAMP.dump"
# Retain 14 days
find "$OUT_DIR" -name 'logistics-*.dump' -mtime +14 -delete
```

A copy of this pattern lives in [`scripts/backup-postgres.sh`](../scripts/backup-postgres.sh).

## Upload volume

Snapshot or `rsync` the Docker volume mounted at `/app/uploads` (compose `import_uploads`) to object storage on the same schedule as DB dumps.

## Restore drill (monthly)

1. Provision a disposable Postgres instance.
2. `pg_restore -U logistics -d logistics_restore logistics-YYYYMMDD.dump`
3. Point a staging API at the restore DB; run `pytest backend/tests/test_multitenancy.py` or manual two-tenant smoke.
4. Record: date, dump name, RPO/RTO observed, operator initials — append to the table below.

| Date (UTC) | Dump | RPO estimate | RTO estimate | Operator | Notes |
|------------|------|--------------|--------------|----------|-------|
| 2026-07-27 | _template — replace after first drill_ | ≤24h | ≤4h | | First drill pending — schedule within 30 days of production pilot |
| | | | | | |

## Targets (initial)

- **RPO:** ≤ 24 hours (nightly)
- **RTO:** ≤ 4 hours for staging-validated restore (improve as automation matures)

These are operational goals, not contractual SLAs unless written into a customer agreement.
