# Procedure — Evidence collection runbook

**Purpose:** Populate [../evidence/](../evidence/) for Type I design support and future Type II observation.

## Folder map

| Folder | Put here |
|--------|----------|
| `access-reviews/` | Quarterly review markdown/PDF |
| `change-tickets/` | Release notes with git SHA / image tag; emergency change write-ups |
| `backup-drills/` | Dated restore drill records |
| `vuln-scans/` | CI audit exports, ZAP HTML, dependency reports |
| `logging-monitoring/` | Redacted sample logs; Sentry project settings screenshot (no PII) |
| `policies-approvals/` | Signed policy PDFs or email approvals |
| `pentest/` | External report PDF + remediations tracker |

## Rules

1. Prefer **redacted** artifacts — no live JWT secrets, password hashes, or full customer PII.
2. Name files with ISO dates: `YYYY-MM-DD-description.ext`.
3. Update [../control-matrix.md](../control-matrix.md) evidence paths if you invent new locations.
4. Pen test: follow [../evidence/pentest/README.md](../evidence/pentest/README.md) when the firm delivers.
5. Do not commit production `.env` files.

## Type I vs Type II

- **Type I:** Policies + system description + sample design evidence may suffice for “design.”
- **Type II:** Need repeated access reviews, drills, change tickets, and monitoring samples across the examination period.
