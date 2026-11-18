import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { AppState } from 'react-native'
import * as authApi from '../api/auth'
import { configureApiBaseUrl } from '../api/client'
import {
  clearTokens,
  getAccessToken,
  getTenantSlug,
  getTenantBaseUrl,
  saveTenantSlug,
  saveTenantBaseUrl,
  saveTokens,
  saveAppearanceJson,
  loadAppearanceJson,
  saveBrandingJson,
  loadBrandingJson,
  saveLastRole,
} from './secureTokens'
import { unlockWithBiometrics } from './biometric'
import { mapAppearanceFromApi } from '../theme/mapAppearance'
import { AppearanceState, defaultAppearance } from '../theme/tokens'
import {
  TenantBranding,
  defaultBranding,
  mapTenantBranding,
  appearanceFromBranding,
} from '../theme/branding'
import { normalizeRole, isFieldRole, AppRole } from './roles'
import { flushMutationQueue } from '../offline/mutationQueue'

export type AuthUser = {
  id: string
  email: string
  name: string
  role: AppRole
  tenantSlug?: string | null
  enabledModules?: string[]
  mustChangePassword?: boolean
}

type AuthState = {
  ready: boolean
  locked: boolean
  user: AuthUser | null
  workspace: authApi.ResolvedWorkspace | null
  appearance: AppearanceState
  branding: TenantBranding
  deniedRole: boolean
  bootstrap: () => Promise<void>
  setWorkspace: (w: authApi.ResolvedWorkspace) => void
  signIn: (
    email: string,
    password: string,
    mfa?: { code: string; token: string },
  ) => Promise<{
    mfaRequired?: boolean
    mfaToken?: string | null
  }>
  signOut: () => Promise<void>
  unlock: () => Promise<boolean>
  setAppearance: (a: AppearanceState) => void
  setBranding: (b: TenantBranding) => void
  clearMustChangePassword: () => void
}

const AuthContext = createContext<AuthState | null>(null)

const DESKTOP_ONLY =
  'This account role is not enabled for the field app. Use the desktop CRM.'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [workspace, setWorkspaceState] = useState<authApi.ResolvedWorkspace | null>(null)
  const [appearance, setAppearance] = useState<AppearanceState>(defaultAppearance)
  const [branding, setBranding] = useState<TenantBranding>(defaultBranding)
  const [deniedRole, setDeniedRole] = useState(false)

  const applyShellAppearance = useCallback(async (slug: string, shell: any, inline?: TenantBranding | null) => {
    const fromApi = mapAppearanceFromApi(shell?.appearance)
    const brandFromShell =
      inline ||
      mapTenantBranding(shell?.tenant_branding) ||
      mapTenantBranding(shell?.appBranding) ||
      null

    let nextAppearance = fromApi
    let nextBranding = brandFromShell || defaultBranding
    const ab = shell?.appBranding
    const abPrimary = String(ab?.primaryColor ?? ab?.primary_color ?? '').trim()
    const abSecondary = String(ab?.secondaryColor ?? ab?.secondary_color ?? '').trim()

    if (ab) {
      nextBranding = {
        primaryColor: brandFromShell?.primaryColor || abPrimary || defaultBranding.primaryColor,
        secondaryColor:
          brandFromShell?.secondaryColor || abSecondary || defaultBranding.secondaryColor,
        logoUrl: brandFromShell?.logoUrl ?? ab.applicationLogoUrl ?? ab.logoUrl ?? null,
        applicationName: ab.applicationName || brandFromShell?.applicationName || null,
      }
    }

    const hasTenantColors = Boolean(brandFromShell?.primaryColor || abPrimary)
    if (hasTenantColors) {
      nextAppearance = appearanceFromBranding(nextBranding, nextAppearance)
    }

    setAppearance(nextAppearance)
    setBranding(nextBranding)
    await saveAppearanceJson(slug, JSON.stringify(nextAppearance))
    await saveBrandingJson(slug, JSON.stringify(nextBranding))
  }, [])

  const bootstrap = useCallback(async () => {
    try {
      const slug = await getTenantSlug()
      const token = await getAccessToken()
      const savedBase = await getTenantBaseUrl()
      if (savedBase) configureApiBaseUrl(savedBase)

      if (slug) {
        const cached = await loadAppearanceJson(slug)
        if (cached) {
          try {
            setAppearance(mapAppearanceFromApi(JSON.parse(cached)))
          } catch {
            /* ignore */
          }
        }
        const cachedBrand = await loadBrandingJson(slug)
        if (cachedBrand) {
          try {
            setBranding(JSON.parse(cachedBrand))
          } catch {
            /* ignore */
          }
        }
        try {
          const w = await authApi.resolveWorkspace(slug)
          setWorkspaceState(w)
          configureApiBaseUrl(w.baseUrl)
          await saveTenantBaseUrl(w.baseUrl)
        } catch {
          /* offline / slug stale */
        }
      }
      if (!token) {
        setUser(null)
        return
      }
      const unlocked = await unlockWithBiometrics('Unlock nGenSaaS Field').catch(() => true)
      if (!unlocked) {
        setLocked(true)
        return
      }
      setLocked(false)
      const me = await authApi.fetchMe()
      const role = normalizeRole(me.role)
      if (!isFieldRole(role)) {
        setDeniedRole(true)
        setUser(null)
        await clearTokens()
        return
      }
      setDeniedRole(false)
      const authUser: AuthUser = {
        id: me.id,
        email: me.email,
        name: me.name,
        role,
        tenantSlug: me.tenantSlug ?? me.tenant_slug,
        enabledModules: me.enabledModules || me.enabled_modules || [],
        mustChangePassword: Boolean(me.must_change_password ?? me.mustChangePassword),
      }
      setUser(authUser)
      await saveLastRole(role)
      try {
        const shell = await authApi.fetchShell()
        const tslug = String(me.tenantSlug ?? me.tenant_slug ?? slug ?? '')
        if (tslug) await applyShellAppearance(tslug, shell)
        if (shell?.appBranding && slug) {
          setWorkspaceState((prev) =>
            prev
              ? {
                  ...prev,
                  applicationName: shell.appBranding.applicationName || prev.applicationName,
                  applicationLogoUrl:
                    shell.appBranding.applicationLogoUrl ?? prev.applicationLogoUrl,
                }
              : prev,
          )
        }
      } catch {
        /* shell optional for client portal */
      }
      void flushMutationQueue()
    } catch {
      setUser(null)
      await clearTokens()
    } finally {
      setReady(true)
    }
  }, [applyShellAppearance])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && user) {
        void (async () => {
          try {
            const ok = await unlockWithBiometrics('Unlock nGenSaaS Field')
            setLocked(!ok)
            if (ok) void flushMutationQueue()
          } catch {
            setLocked(false)
          }
        })()
      }
    })
    return () => sub.remove()
  }, [user])

  const setWorkspace = useCallback((w: authApi.ResolvedWorkspace) => {
    setWorkspaceState(w)
    configureApiBaseUrl(w.baseUrl)
    void saveTenantSlug(w.slug)
    void saveTenantBaseUrl(w.baseUrl)
  }, [])

  const signIn = useCallback(
    async (email: string, password: string, mfa?: { code: string; token: string }) => {
      if (!workspace?.slug) throw new Error('Select a tenant first')
      configureApiBaseUrl(workspace.baseUrl)
      const result = await authApi.login({
        email,
        password,
        tenantSlug: workspace.slug,
        mfaCode: mfa?.code,
        mfaToken: mfa?.token,
      })
      if (result.mfaRequired && result.mfaToken) {
        return { mfaRequired: true, mfaToken: result.mfaToken }
      }
      if (!result.accessToken) throw new Error('Login failed')
      await saveTokens(result.accessToken, result.refreshToken || null)
      await saveTenantSlug(workspace.slug)
      await saveTenantBaseUrl(workspace.baseUrl)
      setDeniedRole(false)

      if (result.tenantBranding?.primaryColor) {
        setBranding(result.tenantBranding)
        setAppearance((prev) => appearanceFromBranding(result.tenantBranding!, prev))
        await saveBrandingJson(workspace.slug, JSON.stringify(result.tenantBranding))
      }

      const me = await authApi.fetchMe()
      const role = normalizeRole(me.role)
      if (!isFieldRole(role)) {
        setDeniedRole(true)
        await clearTokens()
        setUser(null)
        throw new Error(DESKTOP_ONLY)
      }
      setUser({
        id: me.id,
        email: me.email,
        name: me.name,
        role,
        tenantSlug: me.tenantSlug ?? me.tenant_slug,
        enabledModules: me.enabledModules || me.enabled_modules || [],
        mustChangePassword: Boolean(
          result.mustChangePassword || me.must_change_password || me.mustChangePassword,
        ),
      })
      await saveLastRole(role)
      try {
        const shell = await authApi.fetchShell()
        await applyShellAppearance(workspace.slug, shell, result.tenantBranding)
        if (shell?.appBranding) {
          setWorkspaceState((prev) =>
            prev
              ? {
                  ...prev,
                  applicationName: shell.appBranding.applicationName || prev.applicationName,
                  applicationLogoUrl:
                    shell.appBranding.applicationLogoUrl ?? prev.applicationLogoUrl,
                }
              : prev,
          )
        }
      } catch {
        /* optional */
      }
      setLocked(false)
      void flushMutationQueue()
      return {}
    },
    [workspace, applyShellAppearance],
  )

  const signOut = useCallback(async () => {
    await authApi.logout()
    await clearTokens()
    setUser(null)
    setDeniedRole(false)
    setLocked(false)
  }, [])

  const unlock = useCallback(async () => {
    try {
      const ok = await unlockWithBiometrics('Unlock nGenSaaS Field')
      setLocked(!ok)
      return ok
    } catch {
      setLocked(false)
      return true
    }
  }, [])

  const clearMustChangePassword = useCallback(() => {
    setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev))
  }, [])

  const value = useMemo(
    () => ({
      ready,
      locked,
      user,
      workspace,
      appearance,
      branding,
      deniedRole,
      bootstrap,
      setWorkspace,
      signIn,
      signOut,
      unlock,
      setAppearance,
      setBranding,
      clearMustChangePassword,
    }),
    [
      ready,
      locked,
      user,
      workspace,
      appearance,
      branding,
      deniedRole,
      bootstrap,
      setWorkspace,
      signIn,
      signOut,
      unlock,
      clearMustChangePassword,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth requires AuthProvider')
  return ctx
}
