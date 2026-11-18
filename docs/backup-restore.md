# Backup, restore and monitoring

Production backups run by themselves: the `backup` service in `docker-compose.deploy.yml`
(and `docker-compose.prod.yml` for local production mode) takes a nightly backup, checks the
dump is readable, keeps 14 days, and can copy everything off the server. The `monitor` service
alerts when a service is down, a backup fails or is more than 26 hours old, or the backup disk
is over 85 % full.

## What is backed up

| Asset | How | File |
|---|---|---|
| PostgreSQL (all workspaces) | `pg_dump -Fc`, verified with `pg_restore --list` before it is kept | `backups/db/logistics-<UTC stamp>.dump` |
| Database roles (`lcm_app`, `lcm_api`, …) | `pg_dumpall --globals-only --no-role-passwords` | `backups/db/globals-<stamp>.sql` |
| Uploads (imports, document AI, demo requests, workspace exports) | `tar.gz` of the four upload volumes | `backups/files/uploads-<stamp>.tar.gz` |
| Secrets (`.env`) | **Not** backed up by the service — keep an offline copy in your password manager | — |
| Redis | Not backed up — cache, rate limits and the sign-out list rebuild themselves | — |

Role passwords are deliberately not in the backup. After a restore, `lcm_api` gets its password
again from `DB_APP_PASSWORD` when the API's migration step runs.

## Settings (`.env` on the server)

| Variable | Default | Meaning |
|---|---|---|
| `BACKUP_AT_UTC` | `21:00` | Daily backup time in UTC (21:00 UTC = 02:30 IST) |
| `BACKUP_KEEP_DAYS` | `14` | Days of backups kept on the server |
| `BACKUP_RCLONE_REMOTE` | empty | Off-site target, e.g. `offsite:lcm-backups/prod`. **Strongly recommended** — a backup on the same server is lost with the server |
| `RCLONE_CONFIG_OFFSITE_TYPE` / `_PROVIDER` / `_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` / `_REGION` / `_ENDPOINT` | empty | The `offsite` remote, e.g. `s3` + `AWS`, or `s3` + `Cloudflare` (R2), or `s3` + `Wasabi` |
| `ALERT_WEBHOOK_URL` | empty | Slack / Google Chat / Teams incoming webhook (`{"text": …}`) |
| `ALERT_EMAIL_TO` | empty | Alert e-mails through Brevo (needs `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`) |
| `ALERT_HEARTBEAT_URL` | empty | External dead-man's-switch URL (e.g. healthchecks.io), pinged every minute while everything is healthy — this is what catches the whole server going down |
| `MONITOR_TARGETS` | api, portal-api, lead-ingest, web | Space-separated `name=url` health checks |

Off-site retention is the bucket's job: set a lifecycle rule (e.g. delete after 35 days).

## Everyday commands (on the server, in the deploy folder)

```bash
# Back up now (e.g. before a risky change)
docker compose -f docker-compose.deploy.yml run --rm backup now

# What backups exist
docker compose -f docker-compose.deploy.yml run --rm --entrypoint ls backup -lh /backups/db /backups/files

# Monthly restore drill — restores the newest backup into a throwaway database inside a
# one-off container, compares it with the live database and prints a line for the table below
docker compose -f docker-compose.deploy.yml run --rm backup drill

# Backup / monitor logs
docker compose -f docker-compose.deploy.yml logs --tail 50 backup monitor
```

## Full restore (disaster recovery)

Target: **RPO ≤ 24 h** (nightly backup), **RTO ≤ 4 h**.

1. Stop traffic: `docker compose -f docker-compose.deploy.yml stop web api portal-api lead-ingest bulk-import-worker doc-extract-worker worker-accounting worker-webhooks worker-inbound worker-auto-approve`.
2. Pick the backup (`<stamp>`); if the server is gone, fetch it from the off-site bucket onto a new server with the same compose file and `.env`, and start `postgres` alone.
3. Restore roles, then the database:
   ```bash
   docker compose -f docker-compose.deploy.yml run --rm --entrypoint sh backup -c '
     psql -d postgres -f /backups/db/globals-<stamp>.sql;
     psql -d postgres -c "DROP DATABASE IF EXISTS logistics WITH (FORCE)" -c "CREATE DATABASE logistics OWNER logistics";
     pg_restore -d logistics --no-owner --exit-on-error /backups/db/logistics-<stamp>.dump'
   ```
4. Restore uploads (only if the volumes were lost):
   ```bash
   docker compose -f docker-compose.deploy.yml run --rm --entrypoint sh backup -c \
     'cd /data && tar -xzf /backups/files/uploads-<stamp>.tar.gz'
   ```
   (the upload volumes are mounted read-only in `backup`; for a restore, remove `:ro` for this one run or untar from a temporary container with the volumes mounted read-write)
5. Start everything: `docker compose -f docker-compose.deploy.yml up -d`. The API's migration step recreates the `lcm_api` password and applies any newer migrations.
6. Check: `https://<host>/api/health/ready` is 200, sign in to two workspaces, open one enquiry and one invoice each.
7. Write the incident and the measured RPO/RTO in the table below.

## Restore drill log

| Date (UTC) | Dump | RPO (age of backup) | RTO (restore time) | Operator | Notes |
|---|---|---|---|---|---|
| 2026-11-17 | logistics-20261117T123304Z.dump | 0 min | 0 s | Claude | Development database (18 enquiries) via `backup drill`: 93/93 tables, 63/63 row-level-security tables, migrations match, 0 restore errors — **PASS**. First production drill due within 30 days of the pilot. |
