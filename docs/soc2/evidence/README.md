# Evidence index

Operating artifacts for SOC 2 examinations. Policies describe design; **this tree proves operation** over time.

| Subfolder | Expected artifacts | Procedure |
|-----------|--------------------|-----------|
| [access-reviews/](access-reviews/) | Quarterly access review records | [../procedures/access-review-procedure.md](../procedures/access-review-procedure.md) |
| [change-tickets/](change-tickets/) | Release SHAs, emergency change notes | Change management policy |
| [backup-drills/](backup-drills/) | Monthly restore drill logs | [../procedures/backup-restore-drill-procedure.md](../procedures/backup-restore-drill-procedure.md) |
| [vuln-scans/](vuln-scans/) | CI / ZAP baseline+full / dependency scan exports ([vuln-scans/README.md](vuln-scans/README.md)) | Vulnerability management policy |
| [logging-monitoring/](logging-monitoring/) | Redacted log samples, monitor config | CC4 |
| [policies-approvals/](policies-approvals/) | Signed policy approvals | Information security policy |
| [pentest/](pentest/) | External pen report (**attach later**) | [pentest/README.md](pentest/README.md) |

Collection how-to: [../procedures/evidence-collection-runbook.md](../procedures/evidence-collection-runbook.md).

**Do not** store production secrets here.
