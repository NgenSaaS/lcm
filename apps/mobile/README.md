# nGenSaaS Mobile Suite (Expo)

Cross-platform (Android & iOS) transactional + analytical client for the `{tenant}.ngensaas.shop` multi-tenant freight logistics ecosystem.

## Modules

| Role | Module | Capabilities |
|------|--------|--------------|
| `sales` | Sales CRM | Lead CRUD, pipeline stages, swipe edit/delete |
| `pricing` | Pricing | Tariff CRUD, pending quote feed, margin edits |
| `client_portal` | Client Portal | Quote requests, active shipments + milestones, profile |
| `boss` / `admin` | Boss Console | **Read-only** analytics (revenue, TEU, branch rankings) |

## Auth & tenancy (REQ-1.x)

1. User enters **Tenant Name**
2. App builds `https://{tenant}.{EXPO_PUBLIC_ROOT_DOMAIN}` (default `ngensaas.shop`)
3. `POST /api/auth/login` with Bearer JWT session
4. Tenant branding (`primary_color`, `secondary_color`, `logo_url`) injected into global theme from login payload and/or `/api/app/shell`

Optional: set `EXPO_PUBLIC_API_BASE_URL` to pin a fixed API origin (dev/staging).

## Setup

```bash
cd apps/mobile
cp .env.example .env
npm install
npm start
```

## UX directives

- **Card-centric** layouts (no large tables)
- **Swipe** RTL → delete · LTR → edit
- **Bottom sheets** for create/update (no screen navigation)
- **Optimistic UI** on update/delete with background sync
- **Offline queue** stages failed writes; **409 Conflict** offers Overwrite vs Discard
- **Biometric** unlock after first successful login

## API mapping

SRS paths are preferred; the client falls back to the live CRM/portal surface:

| Mobile / SRS | Platform fallback |
|--------------|-------------------|
| `/sales/leads`, `/sales/pipeline` | `/api/enquiries` |
| `/pricing/tariffs`, `/pricing/quotes/pending` | local tariff cache + `/api/quotations` |
| `/client/*` | `/api/portal/*` (+ staged writes) |
| `/executive/analytics` | `/api/analytics/dashboard` |

## Scripts

| Script | Purpose |
|--------|---------|
| `npm start` | Expo dev server |
| `npm run android` / `ios` | Native targets |
| `npm run typecheck` | TypeScript |
| `npm run test:self` | Lightweight self-tests |
| `eas build -p android --profile preview` | Internal APK |

## Release checklist

- [ ] Set real EAS `projectId` in `app.json`
- [ ] Point `EXPO_PUBLIC_ROOT_DOMAIN` at production apex
- [ ] Smoke each role: sales / pricing / client / boss
- [ ] Confirm biometric + offline conflict flows on device
