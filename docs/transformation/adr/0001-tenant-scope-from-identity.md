# ADR-0001: Tenant scope comes from the authenticated identity, never from the request

- Status: Accepted (2026-11-16)
- Context: Tenancy is resolved from the Host subdomain or an `X-Tenant-Slug` header. The header is
  needed in production by the mobile apps (they cannot use per-tenant hostnames), so it cannot simply
  be disabled. The clients module used the header-derived tenant for data access, letting any staff
  user read another tenant's clients.
- Decision:
  1. For authenticated requests, every query is scoped by `user.tenant_id` (from the DB row of the
     JWT subject, cross-checked against the token's `tenant_id` claim).
  2. Host/header tenant is used only to *select* a workspace before login. After login, if it names a
     different workspace than the user's, the request is rejected with `403`
     (`ensure_workspace_matches`, crm-api and portal-api). Platform admins are exempt.
  3. Unauthenticated machine endpoints (inbound webhooks) resolve tenants only from operator-managed
     routing data in production.
  4. Postgres RLS will be made effective as a second layer (ADR-0002, Phase 1) — application scoping
     remains mandatory.
- Consequences: one extra indexed lookup (`tenants.slug`) per authenticated request that carries a
  slug; cross-tenant mistakes surface as explicit 403s; regression tests in
  `crm-api/src/tenant_isolation_tests.rs` must stay green.
