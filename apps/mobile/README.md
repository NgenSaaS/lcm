# LCM Boss Console (Expo)

Tenant-branded **Boss-only** executive mobile app: workspace slug → Bearer JWT → Home KPIs + Reports charts. CRED-inspired sharp cards (2px radius), Reanimated entrances, theme from `/api/settings/appearance` + branding.

## Setup

```bash
cd apps/mobile
cp .env.example .env
# set EXPO_PUBLIC_API_BASE_URL to your tenant HTTPS origin (no trailing slash)
npm start
```

Deep link workspace: `lcm://t/{slug}` (scheme `lcm` — wire in a later iteration if needed).

## Auth / tenancy

1. User enters workspace slug → `GET /api/public/tenants/resolve?slug=`
2. Login with `{ email, password, tenantSlug }` → JWT includes `tenant_id` / `tenant_slug`
3. API calls use `Authorization: Bearer …`; server resolves tenant from JWT
4. Non-`boss` roles are signed out with a “Desktop only” message

Tokens live in **Expo SecureStore**. Optional biometric lock on Profile.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm start` | Expo dev server |
| `npm run android` / `ios` | Native targets |
| `eas build -p android --profile preview` | Internal APK (configure `eas.json` projectId) |

## Release hardening checklist

- [ ] Set real EAS `projectId` in `app.json`
- [ ] Store privacy nutrition / Data safety aligned with company privacy docs
- [ ] Point `EXPO_PUBLIC_API_BASE_URL` at production API
- [ ] Seed a Boss user on staging and run Maestro/Detox smoke: login → home KPIs → reports
- [ ] Confirm MFA path for Boss accounts that enforce MFA
- [ ] Run `alembic upgrade head` so `032_appearance_settings` is applied

## Sync appearance from web

In desktop **Settings → Theme Manager**, use **Sync to workspace**. Mobile reads the same row via shell / `GET /api/settings/appearance`.
