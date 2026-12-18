import { clearAllFormDrafts } from '../utils/formDrafts'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { nanoid } from 'nanoid'
import { STORAGE_KEY } from '../services/storageService'
import { getImpersonation, isImpersonationTab, showImpersonationEnded } from '../services/impersonation'
import {
  readUsers,
  createUserRecord,
  updateUserRecord,
  deleteUserRecord,
  ensureUsersSeeded,
  migrateLegacyUsersIfNeeded,
  resetUsersToSeed,
  seedUsersDefault,
} from '../services/usersJsonStorage'
import { createDefaultEmailTemplates, mergeEmailTemplatesWithDefaults } from '../services/defaultEmailTemplates'
import { clearLastActivityAt } from '../services/sessionIdle'
import { isApiMode } from '../services/apiMode'
import { isCompleteAuthUser } from '../utils/authSession'
import { resetRequestLoading } from '../services/requestLoading'
import * as crmApi from '../services/crmApi'
import { clientToApiWrite } from '../services/clientApiWrite'
import { enquiryToApiWrite } from '../services/enquiryApiWrite'
import { quotationToApiWrite } from '../services/quotationApiWrite'
import { mergeQuotationItemLabels } from '../utils/documentLineItems'
import { invoiceToApiWrite } from '../services/invoiceApiWrite'
import { I18N_DEFAULT_LOCALE, I18N_ALL_CODES } from '../i18n/languages'
import {
  CODE_MODULE_KEYS,
  defaultCodeConventions,
  formatBusinessCode,
  normalizeModuleConvention,
} from '../services/businessCodeGenerator'
import { DEFAULT_THEME_ID, getPreset, normalizeThemeId, presetFontPairId } from '../theme/presets'
import {
  DEFAULT_COLOR_MODE,
  applyThemeToDocument,
  normalizeColorMode,
  resolveMode,
  sanitizeOverrides,
} from '../theme/applyTheme'
import {
  COLOR_TOKEN_KEYS,
  DEFAULT_ANIMATION_SPEED,
  DEFAULT_DENSITY,
  SCALAR_TOKEN_KEYS,
  normalizeAnimationSpeed,
  normalizeDensity,
  normalizeHex,
} from '../theme/tokens'
import { primaryPaletteColor } from '../theme/primaryPalettes'
import { DEFAULT_FONT_PAIR_ID, normalizeFontPairId } from '../theme/fontPairs'
import { defaultAppBranding, normalizeAppBranding } from '../services/appBranding'
import { canEditSettings } from '../utils/permissions'
import { resolveIsSuperUser } from '../hooks/useIsSuperUser'

function sortLocalesByCatalog(codes) {
  const set = new Set(codes)
  return I18N_ALL_CODES.filter((c) => set.has(c))
}

let brevoApiSyncTimer = null

function canPersistBrevoSettings(get) {
  const { auth, users } = get()
  const user = auth?.user
  if (!user) return false
  return canEditSettings(user.role, resolveIsSuperUser(user, users))
}

/** The e-mail settings people can type; used to tell saved from unsaved. */
export function brevoEditableKey(b) {
  const v = b || {}
  return JSON.stringify([v.apiKey || '', v.senderEmail || '', v.senderName || '', v.replyToEmail || '', v.organizationName || ''])
}

function markBrevoSaved(sent) {
  useAppStore.setState({ brevoSaved: { ...sent } })
}

function scheduleBrevoSettingsSync(get) {
  if (!isApiMode() || !canPersistBrevoSettings(get)) return
  clearTimeout(brevoApiSyncTimer)
  brevoApiSyncTimer = setTimeout(async () => {
    brevoApiSyncTimer = null
    const sent = get().brevoSettings
    try {
      await crmApi.apiPutBrevoSettings(sent)
      markBrevoSaved(sent)
    } catch (e) {
      // Left unsaved: the Settings save bar shows it and Save retries with a visible error.
      console.warn('Brevo settings sync failed', e)
    }
  }, 750)
}

/** Persist Brevo settings immediately (super admin only; sends use server-stored config). */
export async function flushBrevoSettingsToApi() {
  if (!isApiMode()) return { ok: true }
  clearTimeout(brevoApiSyncTimer)
  brevoApiSyncTimer = null
  const state = useAppStore.getState()
  if (!canPersistBrevoSettings(() => state)) return { ok: true, skipped: true }
  const sent = state.brevoSettings
  await crmApi.apiPutBrevoSettings(sent)
  markBrevoSaved(sent)
  return { ok: true }
}

function nowIso() {
  return new Date().toISOString()
}

const initialAuth = () => ({ token: null, user: null })

/**
 * Bumped on every logout so an in-flight `/auth/me` cannot resurrect a session
 * after the user was already cleared by a 401 elsewhere.
 */
let authSessionEpoch = 0
/** Dedupes concurrent login + MainLayout / Strict Mode shell bootstraps. */
let bootstrapInFlight = null

function bumpAuthSessionEpoch() {
  authSessionEpoch += 1
  return authSessionEpoch
}

/** @deprecated use seedUsersDefault from usersJsonStorage — kept for external imports */
export function seedUsers() {
  return seedUsersDefault()
}

function getInitialUsers() {
  if (typeof localStorage === 'undefined') return []
  ensureUsersSeeded()
  return readUsers()
}

/** Session `role` present and non-empty (legacy sessions may omit `role`). */
function hasSessionRole(role) {
  return role != null && String(role).trim() !== ''
}

function defaultBrevoSettings() {
  return {
    apiKey: '',
    apiKeySet: false,
    apiKeyHint: '',
    senderEmail: '',
    senderName: '',
    replyToEmail: '',
    organizationName: '',
  }
}

function defaultBranding() {
  return {
    logoUrl: '',
    logoAlt: 'Company logo',
    logoMaxWidthPx: 160,
    companyName: '',
    accentColor: '#2563eb',
    headerTagline: '',
    footerNote: '',
  }
}

function normalizeEmailTemplate(t) {
  return {
    ...t,
    branding: { ...defaultBranding(), ...(t.branding || {}) },
    isDefault: Boolean(t.isDefault),
  }
}

function mergePersistedCodeConventions(raw) {
  const defs = defaultCodeConventions()
  if (!raw || typeof raw !== 'object') return defs
  return {
    enquiry: normalizeModuleConvention({ ...defs.enquiry, ...raw.enquiry }, 'enquiry'),
    quotation: normalizeModuleConvention({ ...defs.quotation, ...raw.quotation }, 'quotation'),
    invoice: normalizeModuleConvention({ ...defs.invoice, ...raw.invoice }, 'invoice'),
  }
}

function mergePersistedCodeCounters(raw) {
  const z = { enquiry: 0, quotation: 0, invoice: 0 }
  if (!raw || typeof raw !== 'object') return z
  return {
    enquiry: Math.max(0, Math.floor(Number(raw.enquiry) || 0)),
    quotation: Math.max(0, Math.floor(Number(raw.quotation) || 0)),
    invoice: Math.max(0, Math.floor(Number(raw.invoice) || 0)),
  }
}

function normalizeCargoLinesInEnquiry(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return []
  return raw.map((row) => ({
    id: row.id || nanoid(),
    description: String(row.description || '').trim(),
    packagingType: String(row.packagingType || 'cartons'),
    quantity: row.quantity === undefined || row.quantity === null ? undefined : Number(row.quantity),
    grossWeightKg: row.grossWeightKg === undefined || row.grossWeightKg === null ? undefined : Number(row.grossWeightKg),
    volumeCbm: row.volumeCbm === undefined || row.volumeCbm === null ? undefined : Number(row.volumeCbm),
    dimensionsCm: row.dimensionsCm != null ? String(row.dimensionsCm) : undefined,
  }))
}

function normalizeEnquiry(e) {
  const lineItems =
    e.lineItems?.length > 0
      ? e.lineItems.map((li) => ({
          ...li,
          id: li.id || nanoid(),
          quantity: Math.max(1, Number(li.quantity) || 1),
          assignedPricingUserIds: Array.isArray(li.assignedPricingUserIds) ? [...new Set(li.assignedPricingUserIds)] : [],
        }))
      : [
          {
            id: nanoid(),
            description: (e.commodityDescription || e.description || '').trim().slice(0, 500) || 'Line 1',
            quantity: 1,
            assignedPricingUserIds: [],
          },
        ]
  const cargoLines = normalizeCargoLinesInEnquiry(e.cargoLines)
  return {
    ...e,
    lineItems,
    cargoLines,
    additionalServiceTags: Array.isArray(e.additionalServiceTags) ? e.additionalServiceTags : [],
    assignedPricingUserIds: Array.isArray(e.assignedPricingUserIds) ? e.assignedPricingUserIds : [],
    pricingByUser: e.pricingByUser && typeof e.pricingByUser === 'object' ? e.pricingByUser : {},
  }
}

export const useAppStore = create(
  persist(
    (set, get) => ({
      /** Synced from `usersJsonStorage` (local JSON). Not persisted inside zustand blob. */
      users: getInitialUsers(),
      clients: [],
      enquiries: [],
      quotations: [],
      invoices: [],
      crmCounts: {},
      listPageSize: 100,
      auth: initialAuth(),
      /** @deprecated Mirror of the resolved light/dark mode; use `colorMode`. */
      uiTheme: resolveMode(DEFAULT_COLOR_MODE),
      /** @deprecated Mirror of `themeId`, kept for older persisted blobs. */
      chromeTheme: DEFAULT_THEME_ID,
      /**
       * True after a successful API shell bootstrap this session.
       * Not persisted — empty CRM lists are normal; never gate on list lengths.
       */
      crmShellReady: false,
      /** Active theme preset id — see `src/theme/presets`. */
      themeId: DEFAULT_THEME_ID,
      /**
       * True once this user picks their own look (theme menu or Settings). The
       * workspace appearance from the server then no longer overrides it on
       * load; "Reset appearance" clears it so the workspace default applies.
       */
      appearanceUserSet: false,
      /** Google Font pair id — see `src/theme/fontPairs` (default Open Sans). */
      fontPairId: DEFAULT_FONT_PAIR_ID,
      /** `light` | `dark` | `system` (system follows `prefers-color-scheme`). */
      colorMode: DEFAULT_COLOR_MODE,
      /** `comfortable` | `compact` | `dense` — control/row sizing only. */
      density: DEFAULT_DENSITY,
      /** `fast` | `normal` | `slow` — scales motion durations. */
      animationSpeed: DEFAULT_ANIMATION_SPEED,
      /** Per-mode partial token map layered over the preset: `{ light: {}, dark: {} }`. */
      themeOverrides: {},
      /** Global guided tour (synced to API ui_settings when in API mode). */
      appTourEnabled: true,
      quickEnquiryBotEnabled: true,
      bulkImportSyncLimit: 50,
      bulkImportMaxRows: 10000,
      bulkImportWorkerBatchSize: 20,
      /** BCP 47 locale; must be one of `enabledLocales`. */
      locale: I18N_DEFAULT_LOCALE,
      /** Subset of `I18N_ALL_CODES`; at least one code. */
      enabledLocales: [...I18N_ALL_CODES],
      /** Prefix / suffix / digits / date segment for enquiryId, quoteId, invoiceId. */
      codeConventions: defaultCodeConventions(),
      /** Last used sequence per module; next id uses last+1. */
      codeCounters: { enquiry: 0, quotation: 0, invoice: 0 },
      brevoSettings: defaultBrevoSettings(),
      /** Last e-mail settings the server accepted (not persisted). */
      brevoSaved: defaultBrevoSettings(),
      appBranding: defaultAppBranding(),
      emailTemplates: createDefaultEmailTemplates().map(normalizeEmailTemplate),

      /** Call after load / import — reads `logistics-crm-users.json` from localStorage. */
      hydrateUsersFromJson: () => {
        if (isApiMode()) return
        ensureUsersSeeded()
        const users = readUsers()
        set((s) => {
          const auth = s.auth
          if (
            auth?.token &&
            auth?.user?.email &&
            !hasSessionRole(auth.user.role)
          ) {
            const u = users.find(
              (x) =>
                x?.email &&
                String(x.email).toLowerCase() === String(auth.user.email).toLowerCase(),
            )
            if (hasSessionRole(u?.role)) {
              return {
                users,
                auth: {
                  token: auth.token,
                  user: {
                id: u.id,
                email: u.email,
                name: u.name,
                role: u.role,
                isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser) : false,
              },
                },
              }
            }
          }
          return { users }
        })
      },

      // —— Appearance / theme engine ——
      // ThemeProvider is the runtime DOM writer. Setters only update store state
      // so a single effect applies (avoids double resolveThemeVars per click).

      setThemeId: (themeId) => {
        const id = normalizeThemeId(themeId)
        const preset = getPreset(id)
        set({
          themeId: id,
          chromeTheme: id,
          appearanceUserSet: true,
          // A three-colour preset brings its own typeface and (for Desk) its paper mode;
          // the user can still change either afterwards.
          ...(preset?.fontPairId ? { fontPairId: normalizeFontPairId(preset.fontPairId) } : {}),
          ...(preset?.preferredMode ? { colorMode: preset.preferredMode, uiTheme: preset.preferredMode } : {}),
        })
      },

      setFontPairId: (fontPairId) => {
        set({ fontPairId: normalizeFontPairId(fontPairId), appearanceUserSet: true })
      },

      setColorMode: (colorMode) => {
        const mode = normalizeColorMode(colorMode)
        set({ colorMode: mode, uiTheme: resolveMode(mode), appearanceUserSet: true })
      },

      /** @deprecated Use `setColorMode`. Retained for existing dark-mode toggles. */
      setUiTheme: (uiTheme) => {
        get().setColorMode(uiTheme === 'dark' ? 'dark' : 'light')
      },

      /** @deprecated Use `setThemeId`. */
      setChromeTheme: (chromeTheme) => {
        get().setThemeId(chromeTheme)
      },

      setDensity: (density) => {
        set({ density: normalizeDensity(density), appearanceUserSet: true })
      },

      setAnimationSpeed: (animationSpeed) => {
        set({ animationSpeed: normalizeAnimationSpeed(animationSpeed), appearanceUserSet: true })
      },

      /**
       * Override one token for one mode. Pass `null`/`''` to fall back to the
       * preset value; colour keys are hex, scalar keys are numbers.
       */
      setThemeOverride: (mode, key, value) => {
        const m = mode === 'dark' ? 'dark' : 'light'
        const isColor = COLOR_TOKEN_KEYS.includes(key)
        const isScalar = SCALAR_TOKEN_KEYS.includes(key)
        if (!isColor && !isScalar) return
        set((s) => {
          const current = { ...(s.themeOverrides?.[m] || {}) }
          if (value === null || value === undefined || value === '') delete current[key]
          else current[key] = isColor ? normalizeHex(value) : Number(value)
          const next = { ...(s.themeOverrides || {}), [m]: current }
          if (Object.keys(current).length === 0) delete next[m]
          return { themeOverrides: next, appearanceUserSet: true }
        })
      },

      /** Drop overrides for one mode, or all modes when `mode` is omitted. */
      resetThemeOverrides: (mode) => {
        set((s) => {
          if (!mode) return { themeOverrides: {} }
          const next = { ...(s.themeOverrides || {}) }
          delete next[mode === 'dark' ? 'dark' : 'light']
          return { themeOverrides: next }
        })
      },

      /**
       * Set the brand colour from a named palette. Writes `primary` + `link` for
       * both modes so the brand survives a light/dark switch; hover, soft tint,
       * focus ring and readable ink are re-derived downstream.
       */
      setPrimaryPalette: (paletteId) => {
        const light = primaryPaletteColor(paletteId, 'light')
        const dark = primaryPaletteColor(paletteId, 'dark')
        if (!light || !dark) return
        set((s) => ({
          appearanceUserSet: true,
          themeOverrides: {
            ...(s.themeOverrides || {}),
            light: { ...(s.themeOverrides?.light || {}), primary: light, link: light },
            dark: { ...(s.themeOverrides?.dark || {}), primary: dark, link: dark },
          },
        }))
      },

      /** Restore the shipped defaults for the whole appearance section. */
      resetAppearance: () => {
        set({
          themeId: DEFAULT_THEME_ID,
          chromeTheme: DEFAULT_THEME_ID,
          fontPairId: DEFAULT_FONT_PAIR_ID,
          colorMode: DEFAULT_COLOR_MODE,
          density: DEFAULT_DENSITY,
          animationSpeed: DEFAULT_ANIMATION_SPEED,
          themeOverrides: {},
          uiTheme: resolveMode(DEFAULT_COLOR_MODE),
          appearanceUserSet: false,
        })
      },

      setAppTourEnabled: async (enabled) => {
        const on = Boolean(enabled)
        set({ appTourEnabled: on })
        if (isApiMode()) {
          await crmApi.apiPutUiSettings({ appTourEnabled: on })
        }
      },

      setQuickEnquiryBotEnabled: async (enabled) => {
        const on = Boolean(enabled)
        set({ quickEnquiryBotEnabled: on })
        if (isApiMode()) {
          await crmApi.apiPutUiSettings({ quickEnquiryBotEnabled: on })
        }
      },

      setBulkImportSyncLimit: async (limit) => {
        const n = Math.max(1, parseInt(String(limit), 10) || 50)
        set({ bulkImportSyncLimit: n })
        if (isApiMode()) {
          await crmApi.apiPutUiSettings({ bulkImportSyncLimit: n })
        }
      },

      setBulkImportMaxRows: async (limit) => {
        const n = Math.max(1, parseInt(String(limit), 10) || 10000)
        set({ bulkImportMaxRows: n })
        if (isApiMode()) {
          await crmApi.apiPutUiSettings({ bulkImportMaxRows: n })
        }
      },

      setBulkImportWorkerBatchSize: async (size) => {
        const n = Math.max(1, parseInt(String(size), 10) || 20)
        set({ bulkImportWorkerBatchSize: n })
        if (isApiMode()) {
          await crmApi.apiPutUiSettings({ bulkImportWorkerBatchSize: n })
        }
      },

      setI18nLocale: (code) => {
        const c = String(code || '').trim()
        if (!I18N_ALL_CODES.includes(c)) return
        set((s) => {
          if (!s.enabledLocales.includes(c)) return {}
          return { locale: c }
        })
      },

      setI18nEnabledLocales: (codes) => {
        const sorted = sortLocalesByCatalog(Array.isArray(codes) ? codes : [])
        const enabled = sorted.length > 0 ? sorted : [...I18N_ALL_CODES]
        set((s) => ({
          enabledLocales: enabled,
          locale: enabled.includes(s.locale) ? s.locale : enabled[0],
        }))
      },

      toggleI18nLocaleEnabled: (code, wantEnabled) => {
        const c = String(code || '').trim()
        if (!I18N_ALL_CODES.includes(c)) return
        set((s) => {
          if (wantEnabled) {
            if (s.enabledLocales.includes(c)) return {}
            const next = sortLocalesByCatalog([...s.enabledLocales, c])
            return { enabledLocales: next }
          }
          if (s.enabledLocales.length <= 1) return {}
          const next = s.enabledLocales.filter((x) => x !== c)
          if (next.length === 0) return {}
          return {
            enabledLocales: next,
            locale: next.includes(s.locale) ? s.locale : next[0],
          }
        })
      },

      consumeNextDisplayCode: (moduleKey) => {
        if (!CODE_MODULE_KEYS.includes(moduleKey)) {
          return `REF-${nanoid(8)}`
        }
        let result = `REF-${nanoid(8)}`
        set((s) => {
          const cur = s.codeCounters[moduleKey] ?? 0
          const nextSeq = cur + 1
          result = formatBusinessCode(moduleKey, nextSeq, s.codeConventions)
          return {
            codeCounters: { ...s.codeCounters, [moduleKey]: nextSeq },
          }
        })
        return result
      },

      setCodeConvention: (moduleKey, partial) => {
        if (!CODE_MODULE_KEYS.includes(moduleKey)) return
        set((s) => ({
          codeConventions: {
            ...s.codeConventions,
            [moduleKey]: normalizeModuleConvention(
              { ...s.codeConventions[moduleKey], ...partial },
              moduleKey,
            ),
          },
        }))
      },

      resetCodeCounters: () => set({ codeCounters: { enquiry: 0, quotation: 0, invoice: 0 } }),

      /**
       * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
       */
      login: async (email, password = '', opts = {}) => {
        const em = String(email).trim().toLowerCase()
        if (!isApiMode()) {
          const list = get().users || []
          const u = list.find((x) => x?.email && String(x.email).toLowerCase() === em)
          if (!u) {
            return { ok: false, error: 'No user with that email. An admin must create your account first.' }
          }
          const token = nanoid()
          set({
            auth: {
              token,
              user: {
                id: u.id,
                email: u.email,
                name: u.name,
                role: u.role,
                isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser) : false,
              },
            },
          })
          return { ok: true }
        }
        try {
          const loginRes = await crmApi.apiLogin(em, password || undefined, opts)
          if (loginRes.mfaRequired || loginRes.mfa_required) {
            return {
              ok: false,
              mfaRequired: true,
              mfaToken: loginRes.mfaToken || loginRes.mfa_token,
            }
          }
          const mustChangeFromLogin = Boolean(loginRes.mustChangePassword ?? loginRes.must_change_password)
          // Prefer httpOnly cookie when same-origin (Vite proxy). Keep Bearer from the login
          // body when the UI talks cross-origin to the API (e.g. localhost → 127.0.0.1:8000),
          // because SameSite=Lax cookies are not sent on that XHR and /auth/me would 401.
          const accessToken = loginRes.access_token || loginRes.accessToken || null
          // Do not write token-only auth into the store — Login redirects on isAuthed
          // and would mount ProtectedRoute while bootstrap is still fetching clients.
          const me = await crmApi.apiFetchMe(
            accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
          )
          const userObj = {
            id: me.id,
            email: me.email,
            name: me.name,
            role: me.role,
            isSuperUser: me.role === 'admin' ? Boolean(me.isSuperUser ?? me.is_super_user) : false,
            clientId: me.clientId ?? null,
            mustChangePassword: Boolean(me.mustChangePassword ?? mustChangeFromLogin),
            tenantId: me.tenantId ?? me.tenant_id ?? null,
            tenantSlug: me.tenantSlug ?? me.tenant_slug ?? null,
            isPlatformAdmin: Boolean(me.isPlatformAdmin ?? me.is_platform_admin),
            impersonation: me.impersonation || null,
            enabledModules: Array.isArray(me.enabledModules)
              ? me.enabledModules
              : Array.isArray(me.enabled_modules)
                ? me.enabled_modules
                : [],
          }
          set({
            auth: {
              token: accessToken,
              user: userObj,
            },
          })
          // Shell bootstrap is owned by MainLayout (`crmShellReady`) so Login does
          // not hold the UI on `/clients` while ProtectedRoute re-checks `/me`.
          if (userObj.role === 'client_portal') {
            const b = await crmApi.apiGetCrmBranding()
            set({ appBranding: normalizeAppBranding(b) })
          }
          return { ok: true, mustChangePassword: userObj.mustChangePassword }
        } catch (e) {
          const d = e?.response?.data?.detail
          const msg = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join(', ') : e?.message
          return { ok: false, error: msg || 'Login failed' }
        }
      },

      bootstrapFromApi: async (opts = {}) => {
        if (!isApiMode()) return
        if (!opts.force && get().crmShellReady) return
        if (bootstrapInFlight) {
          await bootstrapInFlight
          if (!opts.force && get().crmShellReady) return
        }
        bootstrapInFlight = (async () => {
          const b = await crmApi.apiBootstrap()
          set({
            clients: b.clients,
            enquiries: b.enquiries.map((row) => normalizeEnquiry({ ...row, id: row.id })),
            quotations: b.quotations,
            invoices: b.invoices,
            crmCounts: b.crmCounts || {},
            listPageSize: b.listPageSize || crmApi.DEFAULT_LIST_PAGE_SIZE,
            users: (b.users || [])
              .filter((u) => u && typeof u === 'object' && (u.email || u.id))
              .map((u) => ({
                id: u.id,
                email: u.email || '',
                name: u.name || '',
                role: u.role || 'sales',
                isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser ?? u.is_super_user) : false,
                avatar_url: u.avatar_url ?? u.avatarUrl ?? null,
                clientId: u.clientId ?? u.client_id ?? null,
                mustChangePassword: Boolean(u.mustChangePassword),
                createdAt: u.createdAt || nowIso(),
              })),
            brevoSettings: { ...defaultBrevoSettings(), ...b.brevoSettings },
            brevoSaved: { ...defaultBrevoSettings(), ...b.brevoSettings },
            appBranding: normalizeAppBranding(b.appBranding),
            ...(b.appearance && !get().appearanceUserSet
              ? {
                  themeId: normalizeThemeId(b.appearance.themeId),
                  chromeTheme: normalizeThemeId(b.appearance.themeId),
                  colorMode: normalizeColorMode(b.appearance.colorMode),
                  fontPairId: normalizeFontPairId(
                    b.appearance.fontPairId || presetFontPairId(b.appearance.themeId, DEFAULT_FONT_PAIR_ID),
                  ),
                  density: normalizeDensity(b.appearance.density),
                  animationSpeed: normalizeAnimationSpeed(b.appearance.animationSpeed),
                  ...(b.appearance.primaryOverride
                    ? {
                        themeOverrides: {
                          light: { primary: b.appearance.primaryOverride },
                          dark: { primary: b.appearance.primaryOverride },
                        },
                      }
                    : {}),
                }
              : {}),
            appTourEnabled: b.uiSettings?.appTourEnabled !== false,
            quickEnquiryBotEnabled: b.uiSettings?.quickEnquiryBotEnabled !== false,
            bulkImportSyncLimit: b.uiSettings?.bulkImportSyncLimit ?? 50,
            bulkImportMaxRows: b.uiSettings?.bulkImportMaxRows ?? 10000,
            bulkImportWorkerBatchSize: b.uiSettings?.bulkImportWorkerBatchSize ?? 20,
            emailTemplates: mergeEmailTemplatesWithDefaults(b.emailTemplates).map(normalizeEmailTemplate),
            crmShellReady: true,
          })
        })().finally(() => {
          bootstrapInFlight = null
        })
        await bootstrapInFlight
      },

      logout: () => {
        bumpAuthSessionEpoch()
        clearAllFormDrafts()
        clearLastActivityAt()
        resetRequestLoading()
        set({ auth: initialAuth(), crmShellReady: false })
        if (isApiMode() && getImpersonation()) {
          // Logging out of an impersonated tab ends the impersonation only; the browser's own
          // (super admin) session stays signed in.
          void crmApi.apiLogout().finally(() => showImpersonationEnded('ended'))
          return
        }
        if (isApiMode()) {
          void crmApi.apiLogout()
        }
      },

      /** Rehydrate cookie session after page load (API mode). */
      restoreSessionFromCookie: async (opts = {}) => {
        if (!isApiMode()) return false
        const epoch = authSessionEpoch
        try {
          const me = await crmApi.apiFetchMe({ signal: opts.signal })
          if (epoch !== authSessionEpoch) return false
          const userObj = {
            id: me.id,
            email: me.email,
            name: me.name,
            role: me.role,
            isSuperUser: me.role === 'admin' ? Boolean(me.isSuperUser ?? me.is_super_user) : false,
            clientId: me.clientId ?? null,
            mustChangePassword: Boolean(me.mustChangePassword),
            tenantId: me.tenantId ?? me.tenant_id ?? null,
            tenantSlug: me.tenantSlug ?? me.tenant_slug ?? null,
            isPlatformAdmin: Boolean(me.isPlatformAdmin ?? me.is_platform_admin),
            impersonation: me.impersonation || null,
            enabledModules: Array.isArray(me.enabledModules)
              ? me.enabledModules
              : Array.isArray(me.enabled_modules)
                ? me.enabled_modules
                : [],
          }
          if (!isCompleteAuthUser(userObj)) {
            if (epoch === authSessionEpoch) set({ auth: initialAuth() })
            return false
          }
          set({ auth: { token: null, user: userObj } })
          return true
        } catch (e) {
          // StrictMode remount / timeout abort must not wipe a concurrent good session.
          const canceled =
            e?.code === 'ERR_CANCELED' ||
            e?.name === 'CanceledError' ||
            e?.name === 'AbortError' ||
            opts.signal?.aborted
          if (canceled) {
            // Aborted probe must not treat a persisted profile as an authenticated session.
            return false
          }
          if (epoch === authSessionEpoch) {
            set({ auth: initialAuth() })
          }
          return false
        }
      },

      clearAllData: () => {
        if (isApiMode()) {
          set({ auth: initialAuth(), crmShellReady: false })
          if (typeof document !== 'undefined') {
            document.documentElement.classList.remove('dark')
          }
          return
        }
        resetUsersToSeed()
        set({
          users: readUsers(),
          clients: [],
          enquiries: [],
          quotations: [],
          invoices: [],
          auth: initialAuth(),
          locale: I18N_DEFAULT_LOCALE,
          enabledLocales: [...I18N_ALL_CODES],
          codeConventions: defaultCodeConventions(),
          codeCounters: { enquiry: 0, quotation: 0, invoice: 0 },
          brevoSettings: defaultBrevoSettings(),
          brevoSaved: defaultBrevoSettings(),
          appBranding: defaultAppBranding(),
          emailTemplates: createDefaultEmailTemplates().map(normalizeEmailTemplate),
        })
        get().resetAppearance()
      },

      setAppBranding: (partial) => {
        set((s) => ({
          appBranding: normalizeAppBranding({ ...s.appBranding, ...partial }),
        }))
      },

      // —— Users (JSON file + in-memory sync; swap service for API later) ——
      addUser: async (payload) => {
        if (isApiMode()) {
          const row = await crmApi.apiCreateUser({
            email: payload.email,
            name: payload.name,
            role: payload.role,
            id: payload.id || undefined,
            ...(payload.role === 'admin' ? { isSuperUser: Boolean(payload.isSuperUser) } : {}),
            ...(payload.clientId ? { clientId: payload.clientId } : {}),
            ...(payload.password ? { password: payload.password } : {}),
          })
          set((s) => ({
            users: [...s.users, { ...row, createdAt: row.createdAt || nowIso() }],
          }))
          return row
        }
        const row = createUserRecord(payload)
        set({ users: readUsers() })
        return row
      },

      updateUser: async (id, payload) => {
        if (isApiMode()) {
          const existing = get().users.find((u) => u.id === id)
          const isPortal = existing?.role === 'client_portal'
          const body = isPortal
            ? {
                name: payload.name,
                avatar_url: payload.avatar_url?.trim() || null,
                ...(payload.password?.trim() ? { password: payload.password.trim() } : {}),
              }
            : {
                email: payload.email,
                name: payload.name,
                role: payload.role,
                avatar_url: payload.avatar_url?.trim() || null,
                ...(payload.role === 'admin' ? { isSuperUser: Boolean(payload.isSuperUser) } : { isSuperUser: false }),
                ...(payload.clientId !== undefined ? { clientId: payload.clientId || null } : {}),
                ...(payload.password?.trim() ? { password: payload.password.trim() } : {}),
              }
          const row = await crmApi.apiUpdateUser(id, body)
          set((s) => ({
            users: s.users.map((u) => (u.id === id ? { ...u, ...row, createdAt: u.createdAt } : u)),
          }))
          return
        }
        updateUserRecord(id, payload)
        set({ users: readUsers() })
      },

      deleteUser: async (id) => {
        if (isApiMode()) {
          await crmApi.apiDeleteUser(id)
          set((s) => ({ users: s.users.filter((u) => u.id !== id) }))
          return
        }
        deleteUserRecord(id)
        set({ users: readUsers() })
      },

      // —— Clients ——
      addClient: async (payload) => {
        if (isApiMode()) {
          const row = await crmApi.apiCreateClient(
            clientToApiWrite({ ...payload, id: payload.id || undefined }),
          )
          const usersPage = await crmApi.apiListUsers('all', { limit: crmApi.DEFAULT_LIST_PAGE_SIZE, offset: 0 })
          set((s) => ({
            clients: [...s.clients, row],
            users: (usersPage.items || []).map((u) => ({
              id: u.id,
              email: u.email,
              name: u.name,
              role: u.role,
              avatar_url: u.avatarUrl ?? u.avatar_url ?? '',
              clientId: u.clientId ?? u.client_id ?? null,
              createdAt: u.createdAt,
              mustChangePassword: u.mustChangePassword,
            })),
          }))
          return row
        }
        const id = nanoid()
        const row = {
          id,
          ...payload,
          createdAt: payload.createdAt || nowIso(),
        }
        set((s) => ({ clients: [...s.clients, row] }))
        return row
      },

      updateClient: async (id, payload) => {
        if (isApiMode()) {
          const row = await crmApi.apiUpdateClient(id, clientToApiWrite({ ...payload, id }))
          set((s) => ({
            clients: s.clients.map((c) => (c.id === id ? row : c)),
          }))
          return
        }
        set((s) => ({
          clients: s.clients.map((c) => (c.id === id ? { ...c, ...payload, id } : c)),
        }))
      },

      deleteClient: async (id) => {
        const { enquiries, quotations, invoices } = get()
        const refs = []
        if (enquiries.some((e) => e.clientId === id)) refs.push('enquiries')
        if (quotations.some((q) => q.clientId === id)) refs.push('quotations')
        if (invoices.some((i) => i.clientId === id)) refs.push('invoices')
        if (refs.length) {
          return {
            ok: false,
            error: `Cannot delete: client is referenced by ${refs.join(', ')}. Remove those records first.`,
          }
        }
        const removed = get().clients.find((c) => c.id === id) || null
        let undoId = null
        if (isApiMode()) {
          undoId = await crmApi.apiDeleteClient(id)
        }
        set((s) => ({ clients: s.clients.filter((c) => c.id !== id) }))
        return { ok: true, undoId, removed }
      },

      // —— Enquiries ——
      addEnquiry: async (payload) => {
        if (isApiMode()) {
          const id = nanoid()
          const base = normalizeEnquiry({ ...payload, id })
          const row = await crmApi.apiCreateEnquiry(enquiryToApiWrite({ ...base, id }))
          set((s) => ({ enquiries: [...s.enquiries, normalizeEnquiry(row)] }))
          return normalizeEnquiry(row)
        }
        const id = nanoid()
        const base = normalizeEnquiry({ ...payload, id })
        const row = {
          ...base,
          id,
          createdAt: payload.createdAt || nowIso(),
        }
        set((s) => ({ enquiries: [...s.enquiries, row] }))
        return row
      },

      updateEnquiry: async (id, payload) => {
        if (isApiMode()) {
          const cur = get().enquiries.find((e) => e.id === id)
          const merged = normalizeEnquiry({ ...cur, ...payload, id })
          const row = await crmApi.apiUpdateEnquiry(id, enquiryToApiWrite(merged))
          set((s) => ({
            enquiries: s.enquiries.map((e) => (e.id === id ? normalizeEnquiry(row) : e)),
          }))
          return
        }
        set((s) => ({
          enquiries: s.enquiries.map((e) => {
            if (e.id !== id) return e
            const merged = { ...e, ...payload, id }
            return normalizeEnquiry(merged)
          }),
        }))
      },

      setEnquiryPricingAssignees: async (enquiryId, userIds) => {
        if (isApiMode()) {
          const cur = get().enquiries.find((e) => e.id === enquiryId)
          if (!cur) return
          const row = await crmApi.apiUpdateEnquiry(
            enquiryId,
            enquiryToApiWrite({
              ...cur,
              assignedPricingUserIds: [...new Set(userIds)],
            }),
          )
          set((s) => ({
            enquiries: s.enquiries.map((e) => (e.id === enquiryId ? normalizeEnquiry(row) : e)),
          }))
          return
        }
        set((s) => ({
          enquiries: s.enquiries.map((e) =>
            e.id === enquiryId ? { ...e, assignedPricingUserIds: [...new Set(userIds)] } : e,
          ),
        }))
      },

      deleteEnquiry: async (id) => {
        const removed = get().enquiries.find((e) => e.id === id) || null
        let undoId = null
        if (isApiMode()) {
          undoId = await crmApi.apiDeleteEnquiry(id)
        }
        set((s) => ({ enquiries: s.enquiries.filter((e) => e.id !== id) }))
        return { undoId, removed }
      },

      // —— Quotations ——
      addQuotation: async (payload) => {
        if (isApiMode()) {
          const id = nanoid()
          const writeBody = {
            id,
            ...payload,
            clientResponseToken: payload.clientResponseToken || nanoid(32),
          }
          const row = await crmApi.apiCreateQuotation(quotationToApiWrite(writeBody))
          const merged = {
            ...row,
            clientId: row.clientId ?? payload.clientId,
            enquiryId: row.enquiryId ?? payload.enquiryId,
            items: mergeQuotationItemLabels(row.items, payload.items),
          }
          set((s) => ({ quotations: [...s.quotations, merged] }))
          return merged
        }
        const id = nanoid()
        const row = {
          id,
          ...payload,
          clientResponseToken: payload.clientResponseToken || nanoid(32),
          createdAt: payload.createdAt || nowIso(),
        }
        set((s) => ({ quotations: [...s.quotations, row] }))
        return row
      },

      /**
       * Client-facing accept / reject from email link (same browser session / persisted store).
       * @returns {{ ok: true } | { ok: false, error: string }}
       */
      respondToQuotationClient: async ({ id, token, action }) => {
        const t = String(token || '').trim()
        const next = action === 'accept' ? 'Accepted' : 'Rejected'
        if (action !== 'accept' && action !== 'reject') {
          return { ok: false, error: 'Invalid action.' }
        }
        if (isApiMode()) {
          try {
            const base = import.meta.env.VITE_API_BASE_URL
            await crmApi.apiPublicQuotationRespond(base, id, t, action)
            return { ok: true }
          } catch (e) {
            const msg = e?.message || 'Could not record response.'
            if (e?.status === 403) return { ok: false, error: 'This response link is invalid or has expired.' }
            if (e?.status === 404) return { ok: false, error: 'Quotation not found.' }
            if (e?.status === 409) return { ok: false, error: 'This quotation has already been accepted or declined.' }
            return { ok: false, error: msg }
          }
        }
        const q = get().quotations.find((x) => x.id === id)
        if (!q) return { ok: false, error: 'Quotation not found.' }
        if (!q.clientResponseToken || q.clientResponseToken !== t) {
          return { ok: false, error: 'This response link is invalid or has expired.' }
        }
        if (q.status === 'Accepted' || q.status === 'Rejected') {
          return { ok: false, error: 'This quotation has already been accepted or declined.' }
        }
        set((s) => ({
          quotations: s.quotations.map((x) =>
            x.id === id
              ? { ...x, status: next, clientRespondedAt: nowIso(), clientResponseAction: next }
              : x,
          ),
        }))
        return { ok: true }
      },

      updateQuotation: async (id, payload) => {
        if (isApiMode()) {
          const cur = get().quotations.find((q) => q.id === id)
          const writeBody = { ...cur, ...payload, id }
          const row = await crmApi.apiUpdateQuotation(id, quotationToApiWrite(writeBody))
          const merged = {
            ...row,
            items: mergeQuotationItemLabels(row.items, writeBody.items),
          }
          set((s) => ({
            quotations: s.quotations.map((q) => (q.id === id ? merged : q)),
          }))
          return
        }
        set((s) => ({
          quotations: s.quotations.map((q) => (q.id === id ? { ...q, ...payload, id } : q)),
        }))
      },

      deleteQuotation: async (id) => {
        const removed = get().quotations.find((q) => q.id === id) || null
        let undoId = null
        if (isApiMode()) {
          undoId = await crmApi.apiDeleteQuotation(id)
        }
        set((s) => ({ quotations: s.quotations.filter((q) => q.id !== id) }))
        return { undoId, removed }
      },

      // —— Invoices ——
      addInvoice: async (payload) => {
        if (isApiMode()) {
          const id = nanoid()
          const row = await crmApi.apiCreateInvoice(
            invoiceToApiWrite({
              id,
              ...payload,
            }),
          )
          const merged = {
            ...row,
            clientId: row.clientId ?? payload.clientId,
            quoteId: row.quoteId ?? payload.quoteId,
          }
          set((s) => ({ invoices: [...s.invoices, merged] }))
          return merged
        }
        const id = nanoid()
        const row = {
          id,
          ...payload,
          createdAt: payload.createdAt || nowIso(),
        }
        set((s) => ({ invoices: [...s.invoices, row] }))
        return row
      },

      updateInvoice: async (id, payload) => {
        if (isApiMode()) {
          const cur = get().invoices.find((i) => i.id === id)
          const row = await crmApi.apiUpdateInvoice(
            id,
            invoiceToApiWrite({ ...cur, ...payload, id }),
          )
          set((s) => ({
            invoices: s.invoices.map((inv) => (inv.id === id ? row : inv)),
          }))
          return
        }
        set((s) => ({
          invoices: s.invoices.map((inv) => (inv.id === id ? { ...inv, ...payload, id } : inv)),
        }))
      },

      deleteInvoice: async (id) => {
        const removed = get().invoices.find((inv) => inv.id === id) || null
        let undoId = null
        if (isApiMode()) {
          undoId = await crmApi.apiDeleteInvoice(id)
        }
        set((s) => ({ invoices: s.invoices.filter((inv) => inv.id !== id) }))
        return { undoId, removed }
      },

      /**
       * Undo a delete. In API mode the server puts the record (and everything removed with it)
       * back; the local copy taken at delete time is shown again straight away.
       * @param {{ undoId?: string|null, entityType: 'client'|'enquiry'|'quotation'|'invoice', removed?: object|null }} args
       */
      restoreDeleted: async ({ undoId, entityType, removed }) => {
        if (isApiMode()) {
          if (!undoId) throw new Error('Nothing to restore')
          await crmApi.apiRestoreDeleted(undoId)
        }
        const key = { client: 'clients', enquiry: 'enquiries', quotation: 'quotations', invoice: 'invoices' }[entityType]
        if (key && removed?.id) {
          set((s) => ({ [key]: [removed, ...s[key].filter((r) => r.id !== removed.id)] }))
        }
      },

      /** Merge one invoice row from GET /api/invoices/:id (deep links, PDF flow). */
      upsertInvoice: (row) => {
        if (!row?.id) return
        set((s) => ({
          invoices: [row, ...s.invoices.filter((inv) => inv.id !== row.id)],
        }))
      },

      upsertQuotation: (row) => {
        if (!row?.id) return
        set((s) => ({
          quotations: [row, ...s.quotations.filter((q) => q.id !== row.id)],
        }))
      },

      upsertEnquiry: (row) => {
        if (!row?.id) return
        set((s) => ({
          enquiries: [normalizeEnquiry({ ...row, id: row.id }), ...s.enquiries.filter((e) => e.id !== row.id)],
        }))
      },

      upsertClient: (row) => {
        if (!row?.id) return
        set((s) => ({
          clients: [row, ...s.clients.filter((c) => c.id !== row.id)],
        }))
      },

      setBrevoSettings: (partial) => {
        set((s) => {
          const next = { ...defaultBrevoSettings(), ...s.brevoSettings, ...partial }
          return { brevoSettings: next }
        })
        scheduleBrevoSettingsSync(get)
      },

      hydrateBrevoSettings: (settings) => {
        const next = { ...defaultBrevoSettings(), ...(settings || {}) }
        set({ brevoSettings: next, brevoSaved: next })
      },

      resetEmailTemplatesToDefaults: async () => {
        const defaults = createDefaultEmailTemplates().map(normalizeEmailTemplate)
        if (!isApiMode()) {
          set({ emailTemplates: defaults })
          return
        }
        const existing = [...get().emailTemplates]
        await Promise.all(existing.map((t) => crmApi.apiDeleteEmailTemplate(t.id)))
        const created = []
        for (const row of defaults) {
          const saved = await crmApi.apiCreateEmailTemplate({ ...row })
          created.push(normalizeEmailTemplate(saved))
        }
        set({ emailTemplates: created })
      },

      addEmailTemplate: async (payload) => {
        const id = nanoid()
        const category = payload.category
        const existing = get().emailTemplates.filter((t) => t.category === category)
        const wantsDefault = Boolean(payload.isDefault) || existing.length === 0
        const row = normalizeEmailTemplate({
          id,
          category,
          name: String(payload.name || 'Untitled').trim() || 'Untitled',
          subjectTemplate: String(payload.subjectTemplate ?? ''),
          bodyHtmlTemplate: String(payload.bodyHtmlTemplate ?? ''),
          isDefault: wantsDefault,
          branding: { ...defaultBranding(), ...(payload.branding || {}) },
        })
        if (isApiMode()) {
          const inCat = get().emailTemplates.filter((t) => t.category === category)
          if (wantsDefault && inCat.length) {
            await Promise.all(
              inCat.map((x) => crmApi.apiUpdateEmailTemplate(x.id, { ...x, isDefault: false })),
            )
          }
          const created = await crmApi.apiCreateEmailTemplate({ ...row })
          const norm = normalizeEmailTemplate(created)
          set((s) => {
            let list = s.emailTemplates.map((t) =>
              wantsDefault && t.category === category ? { ...t, isDefault: false } : t,
            )
            list = [...list, norm]
            return { emailTemplates: list }
          })
          return norm
        }
        set((s) => {
          let list = s.emailTemplates.map((t) =>
            wantsDefault && t.category === category ? { ...t, isDefault: false } : t,
          )
          list = [...list, row]
          return { emailTemplates: list }
        })
        return row
      },

      updateEmailTemplate: async (id, payload) => {
        if (isApiMode()) {
          const cur = get().emailTemplates.find((t) => t.id === id)
          if (!cur) return
          const next = normalizeEmailTemplate({
            ...cur,
            ...payload,
            id,
            branding: payload.branding ? { ...cur.branding, ...payload.branding } : cur.branding,
          })
          const saved = await crmApi.apiUpdateEmailTemplate(id, { ...next })
          const norm = normalizeEmailTemplate(saved)
          set((s) => {
            let merged = s.emailTemplates.map((t) => (t.id === id ? norm : t))
            if (norm.isDefault) {
              merged = merged.map((t) =>
                t.category === norm.category ? { ...t, isDefault: t.id === id } : t,
              )
            }
            return { emailTemplates: merged }
          })
          return
        }
        set((s) => {
          const merged = s.emailTemplates.map((t) => {
            if (t.id !== id) return t
            const next = {
              ...t,
              ...payload,
              id,
              branding: payload.branding ? { ...t.branding, ...payload.branding } : t.branding,
            }
            return normalizeEmailTemplate(next)
          })
          const row = merged.find((t) => t.id === id)
          if (row?.isDefault) {
            return {
              emailTemplates: merged.map((t) =>
                t.category === row.category ? { ...t, isDefault: t.id === id } : t,
              ),
            }
          }
          return { emailTemplates: merged }
        })
      },

      deleteEmailTemplate: async (id) => {
        const t = get().emailTemplates.find((x) => x.id === id)
        if (!t) return
        if (isApiMode()) {
          await crmApi.apiDeleteEmailTemplate(id)
        }
        set((s) => {
          const list = s.emailTemplates.filter((x) => x.id !== id)
          const same = list.filter((x) => x.category === t.category)
          if (t.isDefault && same.length) {
            const pickId = same[0].id
            return {
              emailTemplates: list.map((x) =>
                x.category === t.category ? { ...x, isDefault: x.id === pickId } : x,
              ),
            }
          }
          return { emailTemplates: list }
        })
      },

      setDefaultEmailTemplate: async (id) => {
        const t = get().emailTemplates.find((x) => x.id === id)
        if (!t) return
        if (isApiMode()) {
          const sameCat = get().emailTemplates.filter((x) => x.category === t.category)
          await Promise.all(
            sameCat.map((x) =>
              crmApi.apiUpdateEmailTemplate(x.id, {
                ...x,
                isDefault: x.id === id,
              }),
            ),
          )
        }
        set((s) => ({
          emailTemplates: s.emailTemplates.map((x) =>
            x.category === t.category ? { ...x, isDefault: x.id === id } : x,
          ),
        }))
      },
    }),
    {
      name: STORAGE_KEY,
      // An impersonation tab keeps its state to itself (sessionStorage), never the super admin's.
      storage: createJSONStorage(() => (isImpersonationTab() ? sessionStorage : localStorage)),
      version: 17,
      partialize: (state) => {
        const api = isApiMode()
        // Never persist JWT — cookie session + user profile only
        const rawUser = state.auth?.user || null
        const authSafe = {
          token: null,
          user: isCompleteAuthUser(rawUser) ? rawUser : null,
        }
        const base = {
          auth: authSafe,
          themeId: state.themeId,
          fontPairId: state.fontPairId,
          colorMode: state.colorMode,
          density: state.density,
          animationSpeed: state.animationSpeed,
          themeOverrides: state.themeOverrides,
          appearanceUserSet: state.appearanceUserSet,
          appTourEnabled: state.appTourEnabled,
          quickEnquiryBotEnabled: state.quickEnquiryBotEnabled,
          bulkImportSyncLimit: state.bulkImportSyncLimit,
          locale: state.locale,
          enabledLocales: state.enabledLocales,
          codeConventions: state.codeConventions,
          codeCounters: state.codeCounters,
          appBranding: state.appBranding,
        }
        if (api) return base
        return {
          ...base,
          clients: state.clients,
          enquiries: state.enquiries,
          quotations: state.quotations,
          invoices: state.invoices,
          brevoSettings: state.brevoSettings,
          emailTemplates: state.emailTemplates,
        }
      },
      migrate: (persistedState, version) => {
        if (!persistedState) return persistedState
        const next = { ...persistedState }
        if (version < 2) {
          next.enquiries = (next.enquiries || []).map((e) => normalizeEnquiry(e))
        }
        if (version < 3) {
          migrateLegacyUsersIfNeeded(next.users)
          delete next.users
          ensureUsersSeeded()
        }
        if (version < 4) {
          next.brevoSettings = next.brevoSettings || defaultBrevoSettings()
          const tpl = next.emailTemplates
          next.emailTemplates = Array.isArray(tpl) && tpl.length
            ? tpl.map(normalizeEmailTemplate)
            : createDefaultEmailTemplates().map(normalizeEmailTemplate)
        }
        if (version < 5) {
          next.quotations = (next.quotations || []).map((q) => ({
            ...q,
            clientResponseToken: q.clientResponseToken || nanoid(32),
          }))
        }
        if (version < 6 && isApiMode()) {
          delete next.clients
          delete next.enquiries
          delete next.quotations
          delete next.invoices
          delete next.brevoSettings
          delete next.emailTemplates
        }
        if (version < 7) {
          const enabled = sortLocalesByCatalog(
            Array.isArray(next.enabledLocales) ? next.enabledLocales : I18N_ALL_CODES,
          )
          next.enabledLocales = enabled.length > 0 ? enabled : [...I18N_ALL_CODES]
          const loc =
            typeof next.locale === 'string' && I18N_ALL_CODES.includes(next.locale)
              ? next.locale
              : I18N_DEFAULT_LOCALE
          next.locale = next.enabledLocales.includes(loc) ? loc : next.enabledLocales[0]
        }
        if (version < 8) {
          next.codeConventions = mergePersistedCodeConventions(next.codeConventions)
          next.codeCounters = mergePersistedCodeCounters(next.codeCounters)
        }
        if (version < 9) {
          next.chromeTheme = normalizeThemeId(next.chromeTheme)
        }
        if (version < 10) {
          next.appBranding = normalizeAppBranding(next.appBranding)
        }
        if (version < 11) {
          next.appTourEnabled = next.appTourEnabled !== false
        }
        if (version < 12) {
          next.quickEnquiryBotEnabled = next.quickEnquiryBotEnabled !== false
        }
        if (version < 13) {
          // Drop any persisted JWT from older versions
          if (next.auth && typeof next.auth === 'object') {
            next.auth = { token: null, user: next.auth.user || null }
          }
        }
        if (version < 14) {
          // Theme engine: chromeTheme → themeId, uiTheme → colorMode.
          next.themeId = normalizeThemeId(next.themeId ?? next.chromeTheme)
          next.chromeTheme = next.themeId
          next.colorMode = normalizeColorMode(next.colorMode ?? next.uiTheme)
          next.density = normalizeDensity(next.density)
          next.animationSpeed = normalizeAnimationSpeed(next.animationSpeed)
          next.themeOverrides = sanitizeOverrides(next.themeOverrides)
        }
        if (version < 15) {
          next.fontPairId = normalizeFontPairId(next.fontPairId)
        }
        if (version < 16) {
          // Drop incomplete auth.user blobs (SPA HTML misread as `/me`).
          const u = next.auth?.user
          if (u && !isCompleteAuthUser(u)) {
            next.auth = { token: null, user: null }
          }
        }
        if (version < 17) {
          // Harbour becomes the default look. Users still on the previous house
          // default (FreightDesk, no custom colours) move to Harbour navy with
          // Open Sans; anyone who picked another preset or customised keeps it.
          const onOldDefault =
            (next.themeId ?? next.chromeTheme ?? 'freightDesk') === 'freightDesk' &&
            Object.keys(next.themeOverrides || {}).length === 0
          if (onOldDefault) {
            next.themeId = 'harbour'
            next.chromeTheme = 'harbour'
            next.colorMode = 'dark'
            next.uiTheme = 'dark'
            if (!next.fontPairId || next.fontPairId === 'ibmPlex') next.fontPairId = 'openSans'
          }
        }
        return next
      },
      onRehydrateStorage: () => (state) => {
        // Persisted appearance may predate the theme engine or have been edited
        // by hand, so re-normalize through setState (mutating `state` here would
        // not reach subscribers) and push it to the DOM immediately.
        const themeId = normalizeThemeId(state?.themeId ?? state?.chromeTheme)
        const colorMode = normalizeColorMode(state?.colorMode ?? state?.uiTheme)
        const fontPairId = normalizeFontPairId(state?.fontPairId)
        const appearance = {
          themeId,
          chromeTheme: themeId,
          fontPairId,
          colorMode,
          uiTheme: resolveMode(colorMode),
          density: normalizeDensity(state?.density),
          animationSpeed: normalizeAnimationSpeed(state?.animationSpeed),
          themeOverrides: sanitizeOverrides(state?.themeOverrides),
        }
        const scrubAuth =
          state?.auth?.user && !isCompleteAuthUser(state.auth.user)
            ? { auth: { token: null, user: null } }
            : {}
        useAppStore.setState({ ...appearance, ...scrubAuth })
        applyThemeToDocument({ ...appearance, overrides: appearance.themeOverrides })
        queueMicrotask(() => {
          useAppStore.getState().hydrateUsersFromJson()
        })
      },
    },
  ),
)
