import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { Button } from '../components/ui/Button'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { PORTAL_NAV } from '../pages/portal/portalNav'
import { selectEnabledModules } from '../utils/authSession'
import { isModuleEnabled } from '../utils/tenantModules'

const navLinkClass = ({ isActive }) =>
  `rounded-none border px-3 py-2 text-sm font-medium ${
    isActive
      ? 'border-[var(--lcm-primary,var(--color-va-blue))] bg-[var(--lcm-primary-soft,var(--color-va-blue-soft))] text-[var(--lcm-primary,var(--color-va-blue))]'
      : 'border-[var(--lcm-border,#cbd5e1)] text-[var(--lcm-text,#334155)] hover:bg-[var(--lcm-table-header,#f8fafc)] dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'
  }`

export function PortalLayout() {
  const navigate = useNavigate()
  const user = useAppStore((s) => s.auth.user)
  const enabledModules = useAppStore(selectEnabledModules)
  const logout = useAppStore((s) => s.logout)
  const portalOn = isModuleEnabled(enabledModules, 'client_portal')

  function onLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-svh flex-col bg-[var(--lcm-bg,#f1f5f9)] text-[var(--lcm-text,#0f172a)] dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-surface,#ffffff)] dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <AppBrandMark size="portal" />
              <p className="mt-1 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--lcm-primary,var(--color-va-blue))]">
                Client portal · View only
              </p>
              {user?.email ? (
                <p className="text-sm text-[var(--lcm-text-muted,#64748b)] dark:text-slate-400">
                  {user.email}
                </p>
              ) : null}
            </div>
            <Button type="button" variant="ghost" onClick={onLogout}>
              Sign out
            </Button>
          </div>
          {portalOn ? (
            <nav className="mt-4 -mx-1 flex gap-2 overflow-x-auto pb-1" aria-label="Portal">
              {PORTAL_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`${navLinkClass} shrink-0 whitespace-nowrap`}
                  data-tour={`portal-nav${item.to.replace(/^\/portal/, '').replace(/\//g, '-') || '-home'}`}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          ) : null}
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-3 py-6 sm:px-4 sm:py-8">
        <Outlet />
      </main>
    </div>
  )
}
