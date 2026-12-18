# ASVS L2 internal prep worksheet

Companion to the checklist in [security-pentest.md](security-pentest.md). Use during grey-box prep before an external firm.

| ASVS area | Test idea | Result | Tester | Date |
|-----------|-----------|--------|--------|------|
| V2.1 Password | Weak password rejected on change | | | |
| V2.8 MFA | TOTP required when enabled; backup codes | | | |
| V3.2 Session | Logout denylists jti; old cookie rejected | | | |
| V3.5 CSRF | Missing header → fail on cookie POST | | | |
| V4.1 Direct object | Swap invoice UUID across tenants | | | |
| V4.2 Role | Sales cannot hit platform routes | | | |
| V4.3 Portal | Portal JWT on staff-only routes → 403 | | | |
| V5.1 Input | Oversized body → 413 / reject | | | |
| V7.4 Errors | 500 body has no stack in production | | | |
| V9.1 TLS | HTTP→HTTPS; HSTS present | | | |
| V10.3 Secrets | No JWT_SECRET in client bundles | | | |
| V13.1 API | `/api/v1` without key → 401 | | | |
| V13.2 Rate | Login storm → 429 | | | |
| V14.1 Config | OpenAPI disabled in production | | | |

When complete, tick matching rows in [security-pentest.md](security-pentest.md) and update [load-pen-go-no-go.md](load-pen-go-no-go.md).
