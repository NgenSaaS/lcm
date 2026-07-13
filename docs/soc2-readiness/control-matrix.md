# SOC 2 Control Matrix — Logistics CRM

Mapping of AICPA Trust Services Criteria (TSC) to product and operational controls.

**Legend:** Implemented | Partial | Planned | N/A

| TSC | Control | Status | Evidence / location |
|-----|---------|--------|---------------------|
| **CC6.1** | Logical access — RBAC | Implemented | `backend/app/deps.py`, role routes in frontend |
| **CC6.1** | SSO (Google / Azure AD) | Implemented | `backend/app/services/oauth_service.py` (env-gated) |
| **CC6.1** | Unique user identification | Implemented | JWT `sub` + email; users table |
| **CC6.2** | Registration / authorization | Partial | Admin creates users; SSO requires pre-provisioned email |
| **CC6.3** | Role-based permissions | Implemented | admin, boss, sales, pricing, client_portal |
| **CC6.6** | Session timeout | Implemented | 30 min access token; idle logout in UI |
| **CC6.6** | Logout / revocation | Implemented | `/api/auth/logout`, Redis jti revocation |
| **CC6.7** | Transmission confidentiality | Partial | TLS at nginx; internal API HTTP in Docker network |
| **CC6.8** | Malware / prevention | Planned | Container base image scanning in CI |
| **CC7.2** | Security monitoring | Partial | Audit logs; no SIEM integration yet |
| **CC7.2** | Immutable audit trail | Implemented | `audit_logs` table; no UPDATE/DELETE API |
| **CC7.3** | Incident response | Planned | Policy + runbook needed |
| **CC8.1** | Change management | Partial | GitHub PR + CI; formal CAB not documented |
| **CC9.2** | Vendor management (Brevo) | Planned | Brevo DPA / subprocessors list |
| **A1.2** | Availability — backups | Planned | Postgres backup runbook + tested restore |
| **A1.2** | Redis / Postgres HA | Partial | Single-node Docker; replica optional |
| **C1.1** | Confidentiality — encryption at rest | Partial | Depends on VPS/disk encryption |
| **C1.2** | Disposal | N/A | Customer-hosted deployment |
| **PI1.1** | Processing integrity | Partial | Pydantic validation; no formal reconciliation |

## Security headers

| Header | API middleware | nginx (`docker/nginx-web.conf`) |
|--------|----------------|----------------------------------|
| X-Frame-Options | DENY | DENY |
| X-Content-Type-Options | nosniff | nosniff |
| Referrer-Policy | strict-origin-when-cross-origin | same |
| HSTS | Configurable (`SECURITY_HSTS_ENABLED`) | Add on HTTPS server block |
| CSP | Configurable (`SECURITY_CSP`) | Optional at nginx for static SPA |

## Audit log coverage (v1.0)

| Event | Recorded |
|-------|----------|
| login / logout / token_refresh / oauth | Yes |
| client create / update / delete | Yes |
| enquiry / quotation / invoice CRUD | Planned (extend `record_audit`) |
| settings changes | Planned |
| user admin changes | Planned |

## Gaps for Type II (priority)

1. Formal written policies (access, IR, backup, SDLC)
2. Quarterly access review process
3. Penetration test report (annual)
4. Backup restore test evidence
5. Extend audit logging to all CRM mutations
6. Centralized log retention (90+ days)
7. Vendor SOC reports (Brevo, cloud host)
