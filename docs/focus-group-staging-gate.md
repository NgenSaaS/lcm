# Focus-group staging gate (local alpha)

**Target:** `https://alpha.exphosted.com:8443` (`docker-compose.prod.yml` + `prod.local`, project `lcm-prod`).  
**Open criterion:** role-based CRUD works after refresh; `@focus` Playwright suite green; HTML report archived.

## Module × CRUD × API status

| Module | C | R | U | D | Notes |
|--------|---|---|---|---|-------|
| Clients | pass | pass | pass* | pass | *Full PUT after focus-group parity work |
| Enquiries (+ pricing quotes) | pass* | pass | pass* | pass | Line items + assignees + pricingByUser |
| Quotations (+ public respond) | pass* | pass | pass* | pass | Sent → token; public accept/reject |
| Invoices (+ PDF docs) | pass* | pass | pass* | pass | Header + line items required for focus groups |
| Users (staff) | pass | pass | pass | pass | Admin/boss |
| Settings branding / UI | — | pass | pass | — | Admin super |
| Portal lists/detail | — | pass | password | — | View-only commercial data |
| Email templates write | stub | empty | stub | stub | Out of scope |
| Billing checkout / signup | stub | — | — | — | Out of scope |
| Platform tenant provision POST | stub | pass | — | — | Out of scope |
| Webhook settings CRUD | stub | empty | stub | stub | Out of scope |
| Carrier book (CargoAi) | stub | partial | — | — | Out of scope |

\*Parity work tracked in this gate; re-verify after each `api` rebuild.

**Status (2026-08-01):** local alpha rebuilt; `@focus` suite **34/34 green**; report at `artifacts/focus-group-e2e/`.

## Role contract

| Role | Allowed |
|------|---------|
| admin (super) | Full pipeline + users + settings |
| sales | Clients, enquiries, quotations, invoices; assign pricing |
| pricing | Pricing options on assigned enquiry lines only |
| boss | Pipeline ops; settings view rules per product |
| client_portal | Own lists/detail; change password; accept via public respond link |

## Explicit non-goals (focus group)

- SaaS seat billing checkout, self-serve signup, platform tenant create POST  
- Webhook settings CRUD, live Razorpay/Xero, carrier booking  
- In-portal quotation Accept button (use email/public respond)  
- Pixel-level E2E of every secondary customs/compliance control  

## Facilitator smoke (after open)

1. `sales@alpha.demo` / `demo` — create client → enquiry → assign pricing  
2. `pricing@alpha.demo` / `demo` — save two price options  
3. Sales — quotation Sent → copy respond link / E2E accept  
4. Sales — invoice from accepted quote → Invoice PDF  
5. Portal user — see quotation/invoice lists  

## E2E report

```powershell
$env:E2E_BASE_URL="https://alpha.exphosted.com:8443"
$env:E2E_TENANT_SLUG="alpha"
npm run test:e2e:focus
# → playwright-report/ and artifacts/focus-group-e2e/
```

Facilitator pack: [focus-group-handoff.md](./focus-group-handoff.md).
