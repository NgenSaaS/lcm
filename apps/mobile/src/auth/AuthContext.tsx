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
import {
  clearTokens,
  getAccessToken,
  getTenantSlug,
  saveTenantSlug,
  saveTokens,
  saveAppearanceJson,
  loadAppearanceJson,
} from './secureTokens'
import { unlockWithBiometrics } from './biometric'
import { mapAppearanceFromApi } from '../theme/mapAppearance'
import { AppearanceState, defaultAppearance } from '../theme/tokens'

export type AuthUser = {
  id: string
  email: string
  name: string
  role: string
  tenantSlug?: string | null
  enabledModules?: string[]
}

type AuthState = {
  ready: boolean
  locked: boolean
  user: AuthUser | null
  workspace: authApi.ResolvedWorkspace | null
  appearance: AppearanceState
  deniedRole: boolean
  bootstrap: () => Promise<void>
  setWorkspace: (w: authApi.ResolvedWorkspace) => void
  signIn: (email: string, password: string, mfa?: { code: string; token: string }) => Promise<{
    mfaRequired?: boolean
    mfaToken?: string | null
  }>
  signOut: () => Promise<void>
  unlock: () => Promise<boolean>
  setAppearance: (a: AppearanceState) => void
}

const AuthContext = createContext<AuthState | null>(null)

function mapAppearance(raw: any): AppearanceState {
  return mapAppearanceFromApi(raw)
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [workspace, setWorkspaceState] = useState<authApi.ResolvedWorkspace | null>(null)
  const [appearance, setAppearance] = useState<AppearanceState>(defaultAppearance)
  const [deniedRole, setDeniedRole] = useState(false)

  const applyShellAppearance = useCallback(async (slug: string, shell: any) => {
    const fromApi = mapAppearance(shell?.appearance)
    setAppearance(fromApi)
    await saveAppearanceJson(slug, JSON.stringify(fromApi))
  }, [])

  const bootstrap = useCallback(async () => {
    try {
      const slug = await getTenantSlug()
      const token = await getAccessToken()
      if (slug) {
        const cached = await loadAppearanceJson(slug)
        if (cached) {
          try {
            setAppearance(mapAppearance(JSON.parse(cached)))
          } catch {
            /* ignore */
          }
        }
        try {
          const w = await authApi.resolveWorkspace(slug)
          setWorkspaceState(w)
        } catch {
          /* offline / slug stale */
        }
      }
      if (!token) {
        setUser(null)
        return
      }
      const unlocked = await unlockWithBiometrics()
      if (!unlocked) {
        setLocked(true)
        return
      }
      setLocked(false)
      const me = await authApi.fetchMe()
      const role = String(me.role || '').toLowerCase()
      if (role !== 'boss') {
        setDeniedRole(true)
        setUser(null)
        await clearTokens()
        return
      }
      setDeniedRole(false)
      setUser({
        id: me.id,
        email: me.email,
        name: me.name,
        role: me.role,
        tenantSlug: me.tenantSlug ?? me.tenant_slug,
        enabledModules: me.enabledModules || me.enabled_modules || [],
      })
      const shell = await authApi.fetchShell()
      const tslug = String(me.tenantSlug ?? me.tenant_slug ?? slug ?? '')
      if (tslug) await applyShellAppearance(tslug, shell)
      if (shell?.appBranding && slug) {
        setWorkspaceState((prev) =>
          prev
            ? {
                ...prev,
                applicationName:
                  shell.appBranding.applicationName || prev.applicationName,
                applicationLogoUrl:
                  shell.appBranding.applicationLogoUrl ?? prev.applicationLogoUrl,
              }
            : prev,
        )
      }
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
          const ok = await unlockWithBiometrics()
          setLocked(!ok)
        })()
      }
    })
    return () => sub.remove()
  }, [user])

  const setWorkspace = useCallback((w: authApi.ResolvedWorkspace) => {
    setWorkspaceState(w)
    void saveTenantSlug(w.slug)
  }, [])

  const signIn = useCallback(
    async (email: string, password: string, mfa?: { code: string; token: string }) => {
      if (!workspace?.slug) throw new Error('Select a workspace first')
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
      setDeniedRole(false)
      const me = await authApi.fetchMe()
      const role = String(me.role || '').toLowerCase()
      if (role !== 'boss') {
        setDeniedRole(true)
        await clearTokens()
        setUser(null)
        throw new Error('Boss Console is limited to Boss accounts. Use the desktop CRM for other roles.')
      }
      setUser({
        id: me.id,
        email: me.email,
        name: me.name,
        role: me.role,
        tenantSlug: me.tenantSlug ?? me.tenant_slug,
        enabledModules: me.enabledModules || me.enabled_modules || [],
      })
      const shell = await authApi.fetchShell()
      await applyShellAppearance(workspace.slug, shell)
      setLocked(false)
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
    const ok = await unlockWithBiometrics()
    setLocked(!ok)
    return ok
  }, [])

  const value = useMemo(
    () => ({
      ready,
      locked,
      user,
      workspace,
      appearance,
      deniedRole,
      bootstrap,
      setWorkspace,
      signIn,
      signOut,
      unlock,
      setAppearance,
    }),
    [
      ready,
      locked,
      user,
      workspace,
      appearance,
      deniedRole,
      bootstrap,
      setWorkspace,
      signIn,
      signOut,
      unlock,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth requires AuthProvider')
  return ctx
}
