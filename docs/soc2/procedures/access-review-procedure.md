# Procedure — Quarterly access review

**Related policy:** [../policies/access-control-policy.md](../policies/access-control-policy.md)  
**Evidence drop:** [../evidence/access-reviews/](../evidence/access-reviews/)

## Frequency

At least once per calendar quarter for production (and staging if it holds customer-like data).

## Steps

1. Export or list:
   - Platform admins
   - Per-tenant staff users (sample all tenants or risk-based sample)
   - Portal users for high-sensitivity tenants if contracted
   - Active `/api/v1` API keys (ids only — not secrets)
2. For each identity confirm: still employed / still needs role; MFA/OIDC status where required.
3. Disable or demote stale accounts the same day where practical.
4. Record review in a dated file, e.g. `evidence/access-reviews/YYYY-Qn.md`:

```markdown
# Access review YYYY-Qn
Date: 
Reviewer: 
Scope: production platform + tenants [list]
Findings: (none | list)
Actions taken: 
Next review due: 
```

5. Store approvals (email/PDF) under `evidence/policies-approvals/` if management sign-off is required.
