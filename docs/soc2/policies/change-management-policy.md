# Change management policy

**Owner:** Engineering  
**Review cycle:** Annual  
**Approval:** Name ________ Date ________  

## 1. Purpose

Ensure changes to LCM production systems are authorized, tested, and traceable.

## 2. Scope

Application code, infrastructure-as-code / compose, database schema (Alembic), CI/CD configuration, and production configuration secrets (process, not values in git).

## 3. Policy statements

1. Production changes are delivered through version control (git) with pull/merge request review by at least one qualified reviewer (except documented emergency changes).
2. Automated CI (tests and security scans: Bandit, pip-audit, npm audit) shall pass on the default pipeline before merge/deploy where applicable.
3. Database schema changes use Alembic migrations; destructive changes require backup verification first.
4. Releases to production are recorded (commit SHA / image tag / date) under `../evidence/change-tickets/`.
5. **Emergency changes** may bypass normal review to restore service or mitigate S1 security risk; they must be documented within two business days with retrospective review.
6. Feature flags and environment configuration that affect security (e.g. billing enforce, denylist fail-closed, OIDC) follow the same change discipline.

## 4. Related documents

- [../../.github/DEPLOY.md](../../../.github/DEPLOY.md) (if present)
- CI workflows under `.github/workflows/`
- [../control-matrix.md](../control-matrix.md) (CC5, CC8)
