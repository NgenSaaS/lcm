# nGenSaaS Mobile Suite (Expo)

Cross-platform (Android & iOS) transactional + analytical client for the `{tenant}.ngensaas.shop` multi-tenant freight logistics ecosystem.

SDK: **Expo 57** — see [docs.expo.dev/versions/v57.0.0](https://docs.expo.dev/versions/v57.0.0/) before changing native config.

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

Optional: set `EXPO_PUBLIC_API_BASE_URL` to pin a fixed API origin (local/dev only). **EAS preview/production do not set this** so multi-tenant login works.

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
| `npm run build:preview:android` | EAS internal APK (`preview`) |
| `npm run build:production:android` | EAS Play Store AAB (`production`) |

## EAS builds (Android first)

Project: `app.json` → `extra.eas.projectId` · owner `praburaj06` · EAS slug `lcm-boss-console` · Android package `shop.ngensaas.mobile`.

### Preflight

```bash
cd apps/mobile
npm ci
npm run typecheck
npm run test:self
npx eas-cli whoami          # must be logged in with access to the EAS project
# npx eas-cli build:configure   # only if project link is broken
```

Bake-in env (see [`eas.json`](eas.json)):

| Profile | Artifact | `EXPO_PUBLIC_ROOT_DOMAIN` | `EXPO_PUBLIC_API_BASE_URL` |
|---------|----------|---------------------------|----------------------------|
| `preview` | internal APK | `ngensaas.shop` | unset (tenant host) |
| `production` | AAB (`autoIncrement`) | `ngensaas.shop` | unset (tenant host) |
| `development` | dev client | (local) | (local) |

### Preview APK (internal install)

```bash
npm run build:preview:android
# or: npx eas-cli build -p android --profile preview
```

1. Download the APK from the EAS build page / CLI URL.
2. Install on a device.
3. Smoke: login with a real `{tenant}.ngensaas.shop` slug; exercise sales / pricing / client / boss as applicable; biometric if enrolled.
4. Archive the EAS build URL + git SHA.

### Production AAB (Play Store–ready, no submit yet)

```bash
npm run build:production:android
# or: npx eas-cli build -p android --profile production
```

Produces an AAB with remote version auto-increment. **Do not** run `eas submit` until Play Console app + service account credentials are configured (`eas.json` → `submit.production` stays empty until then).

### Out of scope (this pass)

- iOS IPA / App Store (Apple Developer + certs required).
- Changing `bundleIdentifier` / Android `package`.
- GitHub Actions `EXPO_TOKEN` automation (add after manual EAS builds are proven).

## Release checklist

- [x] EAS `projectId` present in `app.json`
- [x] `EXPO_PUBLIC_ROOT_DOMAIN=ngensaas.shop` on preview + production profiles
- [ ] `npx eas-cli login` then `npx eas-cli whoami` (or set `EXPO_TOKEN` for CI)
- [ ] Preview APK: `npm run build:preview:android` → install → smoke tenant login on `*.ngensaas.shop`
- [ ] Smoke each role: sales / pricing / client / boss against live SaaS
- [ ] Confirm biometric + offline conflict flows on device
- [ ] (Later) Production AAB: `npm run build:production:android` — upload via Play Console / `eas submit` when credentials exist
