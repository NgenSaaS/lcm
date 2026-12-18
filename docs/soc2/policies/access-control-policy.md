# Access control policy

**Owner:** Engineering / Operations  
**Review cycle:** Annual  
**Approval:** Name ________ Date ________  

## 1. Purpose

Ensure only authorized individuals and systems access LCM functions and data, consistent with least privilege and tenant isolation.

## 2. Scope

Human users (platform, staff, portal), API keys, webhook endpoints, and infrastructure (SSH, cloud console, database).

## 3. Policy statements

1. **Unique identities** — Shared generic logins for production CRM access are prohibited except break-glass accounts with logging and time-bound use.
2. **Authentication** — Passwords meet application password policy. MFA (TOTP) and/or OIDC SSO shall be enabled for production operators when feasible; portal users follow forced password-change gates where configured.
3. **Sessions** — Production uses httpOnly access cookies, CSRF protection for cookie sessions, and JWT revocation (denylist) on logout; production denylist fails closed if Redis is unavailable.
4. **Authorization** — Access is role-based (platform vs staff roles vs portal). Cross-tenant CRM access is forbidden except via documented platform control-plane operations.
5. **Tenant isolation** — Application and database controls enforce `tenant_id` boundaries (JWT claims + Postgres RLS).
6. **Joiner / mover / leaver** — Access is provisioned on hire/role change and revoked on termination within one business day for production systems (or sooner for S1 risk).
7. **Periodic review** — Production access is reviewed at least **quarterly** per [../procedures/access-review-procedure.md](../procedures/access-review-procedure.md).
8. **Machine access** — API keys are tenant-scoped, stored as secrets, and rotatable. Webhook endpoints verify signatures when secrets are configured.
9. **Infrastructure** — Production Postgres and Redis shall not be publicly reachable; operator SSH uses key-based auth and MFA where the host provider supports it.

## 4. Related documents

- [../../multitenancy.md](../../multitenancy.md)
- [../../security-overview.md](../../security-overview.md)
- [../control-matrix.md](../control-matrix.md) (CC6)
