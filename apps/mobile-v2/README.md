# nGenSaaS Field (Expo 57)

Sales, Pricing, and Client Portal only. Boss, admin, and management reports stay on the desktop CRM.

The previous suite lives in [`apps/mobile`](../mobile) (`lcm-boss-console`) and is frozen. Do not import screens or API modules from it.

SDK: **Expo 57** — read [docs.expo.dev/versions/v57.0.0](https://docs.expo.dev/versions/v57.0.0/) before changing native config.

## Roles

| Role | Tabs | Live APIs |
|------|------|-----------|
| `sales` | Home, Clients, Enquiries, Documents | Clients + enquiries CRUD; quotations + invoices |
| `pricing` | Inbox, Pricing job | Assigned enquiries; save `{ pricingByUser }` like web EnquiryPricing |
| `client_portal` | Quotes, Shipments, Invoices, Profile | Portal lists/details; invoice pay + PDF/BL |

`boss` / `admin` are rejected with a desktop-CRM message.

## Visual system

The visual system is **NgenSaaS** kit colors (primary `#1E90FF`, red `#FF1E2A`, navy `#0B2B5B`) with IBM Plex Sans + Mono and **zero radius**. Tenant `primary_color` / `logo_url` and `/api/app/shell` appearance apply **only when the API sends them**.

## Setup

```bash
cd apps/mobile-v2
cp .env.example .env
npm install
npm start
```

Optional: set `EXPO_PUBLIC_API_BASE_URL` to pin a fixed origin (local/dev only). Leave unset for multi-tenant EAS builds (`https://{tenant}.ngensaas.shop`).

## Scripts

| Script | Purpose |
|--------|---------|
| `npm start` | Expo dev server |
| `npm run typecheck` | TypeScript |
| `npm run test:self` | Appearance + role self-tests |
| `npm run build:preview:android` | Internal APK via **`npx eas-cli`** (no global `eas` required) |
| `npm run build:production:android` | Play Store AAB |

## Preview APK (Windows)

Global `eas` is often missing. Always use the local CLI:

```powershell
cd D:\logistics-crm\apps\mobile-v2
npm ci
npm run typecheck
npm run test:self
npx eas-cli whoami
npx eas-cli build:configure   # first time only — creates extra.eas.projectId
npx eas-cli build -p android --profile preview
```

Or: `npm run build:preview:android`.

EAS slug `ngensaas-field` · Android package `shop.ngensaas.field` · scheme `ngensaasfield`.
