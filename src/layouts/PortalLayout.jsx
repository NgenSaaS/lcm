import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { Button } from '../components/ui/Button'
import { AppBrandMark } from '../components/branding/AppBrandMark'

const navLinkClass = ({ isActive }) =>
  `rounded-none border px-3 py-2 text-sm font-medium ${
    isActive
      ? 'border-[var(--color-va-blue)] bg-[var(--color-va-blue-soft)] text-[var(--color-va-blue)]'
      : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'
  }`

export function PortalLayout() {
  const navigate = useNavigate()
  const user = useAppStore((s) => s.auth.user)
  const logout = useAppStore((s) => s.logout)

  function onLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-svh flex-col bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <AppBrandMark size="portal" />
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-[var(--color-va-blue)]">
              Client portal · Shipment tracking
            </p>
            {user?.email ? <p className="text-sm text-slate-600 dark:text-slate-400">{user.email}</p> : null}
          </div>
          <nav className="flex flex-wrap items-center gap-2">
            <NavLink to="/portal/shipments" className={navLinkClass}>
              My shipments
            </NavLink>
            <NavLink to="/portal/help" className={navLinkClass}>
              Help
            </NavLink>
            <Button type="button" variant="ghost" onClick={onLogout}>
              Sign out
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
    </div>
  )
}
