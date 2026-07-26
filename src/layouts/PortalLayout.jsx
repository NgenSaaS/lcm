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
      ? 'border-[var(--color-va-blue)] bg-[var(--color-va-blue-soft)] text-[var(--color-va-blue)]'
      : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'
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
    <div className="flex min-h-svh flex-col bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <AppBrandMark size="portal" />
              <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-[var(--color-va-blue)]">
                Client portal · View only
              </p>
              {user?.email ? <p className="text-sm text-slate-600 dark:text-slate-400">{user.email}</p> : null}
            </div>
            <Button type="button" variant="ghost" onClick={onLogout}>
              Sign out
            </Button>
          </div>
          {portalOn ? (
            <nav className="mt-4 -mx-1 flex gap-2 overflow-x-auto pb-1">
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
