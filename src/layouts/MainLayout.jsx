import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useAppStore } from '../store/useAppStore'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canAccessSettings, canAccessBulkImport } from '../utils/permissions'
import { Button } from '../components/ui/Button'
import { navIcons } from '../components/ui/NavIcons'
import { toast } from 'sonner'
import { isApiMode } from '../services/apiMode'
import { AppBreadcrumbs } from '../components/navigation/AppBreadcrumbs'
import { OnboardingBanner } from '../components/OnboardingBanner'
import { NpsBanner } from '../components/NpsBanner'
import { useI18n } from '../i18n/I18nProvider.jsx'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { SidebarCollapseToggle } from '../components/navigation/SidebarCollapseToggle'
import { selectEnabledModules, selectIsAuthenticated, selectIsPlatformAdmin } from '../utils/authSession'
import { isModuleEnabled, moduleForPath } from '../utils/tenantModules'

const navDef = [
  { to: '/platform', labelKey: 'nav.platform', icon: 'settings', roles: ['admin', 'sales', 'pricing', 'boss'], platformAdminOnly: true },
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: 'dashboard', roles: ['admin', 'sales', 'pricing', 'boss'] },
  { to: '/reports', labelKey: 'nav.reports', icon: 'reports', roles: ['admin', 'boss'], module: 'reports' },
  { to: '/shipments', labelKey: 'nav.shipments', icon: 'enquiries', roles: ['admin', 'boss'], module: 'shipments' },
  { to: '/clients', labelKey: 'nav.clients', icon: 'clients', roles: ['admin', 'sales', 'boss'], module: 'clients' },
  { to: '/enquiries', labelKey: 'nav.enquiries', icon: 'enquiries', roles: ['admin', 'sales', 'pricing', 'boss'], module: 'enquiries' },
  { to: '/quotations', labelKey: 'nav.quotations', icon: 'quotations', roles: ['admin', 'sales', 'boss'], module: 'quotations' },
  { to: '/invoices', labelKey: 'nav.invoices', icon: 'invoices', roles: ['admin', 'sales', 'boss'], module: 'invoices' },
  { to: '/import/upload', labelKey: 'nav.importUpload', icon: 'clients', roles: ['admin'], module: 'bulk_import' },
  { to: '/import/jobs', labelKey: 'nav.importJobs', icon: 'reports', roles: ['admin'], module: 'bulk_import' },
  { to: '/users', labelKey: 'nav.users', icon: 'users', roles: ['admin', 'boss'] },
  { to: '/email-templates', labelKey: 'nav.emailTemplates', icon: 'mail', roles: ['admin', 'boss'], module: 'email_templates' },
  { to: '/help', labelKey: 'nav.help', icon: 'help', roles: ['admin', 'sales', 'pricing', 'boss'] },
  { to: '/settings', labelKey: 'nav.settings', icon: 'settings', roles: ['boss'] },
]

/** Sidebar order for everyone except `boss` (still filtered by each item's `roles`). */
const navOrderNonBoss = [
  '/platform',
  '/dashboard',
  '/clients',
  '/enquiries',
  '/quotations',
  '/invoices',
  '/import/upload',
  '/import/jobs',
  '/shipments',
  '/reports',
  '/users',
  '/email-templates',
  '/help',
  '/settings',
]

/** Sidebar order for `boss` only. */
const navOrderBoss = [
  '/platform',
  '/dashboard',
  '/reports',
  '/clients',
  '/enquiries',
  '/quotations',
  '/invoices',
  '/import/upload',
  '/import/jobs',
  '/shipments',
  '/users',
  '/email-templates',
  '/help',
  '/settings',
]

function sortNavForRole(items, role) {
  const order = role === 'boss' ? navOrderBoss : navOrderNonBoss
  const rank = (to) => {
    const i = order.indexOf(to)
    return i === -1 ? 999 : i
  }
  return [...items].sort((a, b) => rank(a.to) - rank(b.to))
}

function isNavActive(pathname, itemTo) {
  if (itemTo === '/dashboard') return pathname === '/dashboard'
  return pathname === itemTo || pathname.startsWith(`${itemTo}/`)
}

function canSeeNavItem(item, role, isSuperUser, isPlatformAdmin, enabledModules) {
  if (item.platformAdminOnly) return Boolean(isPlatformAdmin)
  const moduleCode = item.module || moduleForPath(item.to)
  if (!isModuleEnabled(enabledModules, moduleCode)) return false
  if (item.to === '/settings') return canAccessSettings(role, isSuperUser)
  if (item.to === '/import/upload' || item.to === '/import/jobs') {
    return canAccessBulkImport(role, isSuperUser)
  }
  return role ? item.roles.includes(role) : true
}

function NavItems({ onNavigate, collapsed }) {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const enabledModules = useAppStore(selectEnabledModules)
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const navigate = useNavigate()
  const logout = useAppStore((s) => s.logout)
  const location = useLocation()
  const { t } = useI18n()

  const nav = sortNavForRole(
    navDef.filter((item) =>
      canSeeNavItem(item, role, isSuperUser, isPlatformAdmin, enabledModules),
    ),
    role,
  )

  const linkClass = (itemTo) => {
    const active = isNavActive(location.pathname, itemTo)
    return `group flex items-center gap-3 border-l-[3px] px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
      active
        ? 'border-[var(--color-va-blue)] bg-[var(--color-va-sidebar-active)] text-[var(--color-va-blue)] dark:text-blue-400'
        : 'border-transparent text-slate-600 hover:bg-[var(--color-va-sidebar-hover)] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[var(--color-va-sidebar-hover)] dark:hover:text-slate-100'
    } ${collapsed ? 'justify-center px-2' : ''}`
  }
  const iconClass =
    'text-slate-400 group-aria-[current=page]:text-[var(--color-va-blue)] dark:group-aria-[current=page]:text-blue-400 dark:text-slate-500'

  return (
    <nav className={`flex flex-col ${collapsed ? 'items-stretch' : ''}`}>
      {!collapsed ? (
        <p className="app-chrome-nav-heading mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--color-va-blue)] dark:text-blue-400">
          {t('nav.mainMenu')}
        </p>
      ) : null}
      <div className="flex flex-col gap-0">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.navEnd === true}
            onClick={onNavigate}
            className={linkClass(item.to)}
            title={collapsed ? t(item.labelKey) : undefined}
            data-tour={`nav${item.to.replace(/\//g, '-')}`}
          >
            <span className={iconClass}>{navIcons[item.icon]}</span>
            {!collapsed ? <span>{t(item.labelKey)}</span> : null}
          </NavLink>
        ))}
      </div>

      {!collapsed ? (
        <p className="app-chrome-nav-heading mb-2 mt-6 px-3 text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--color-va-blue)] dark:text-blue-400">
          {t('nav.account')}
        </p>
      ) : (
        <div className="my-3 border-t border-[var(--color-va-sidebar-border)]" />
      )}
      {!isAuthed ? (
        <NavLink
          to="/login"
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 border-l-[3px] px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
              isActive
                ? 'border-[var(--color-va-blue)] bg-[var(--color-va-sidebar-active)] text-[var(--color-va-blue)] dark:text-blue-400'
                : 'border-transparent text-slate-600 hover:bg-[var(--color-va-sidebar-hover)] hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            } ${collapsed ? 'justify-center' : ''}`
          }
          title={collapsed ? t('nav.login') : undefined}
        >
          <span className={iconClass}>{navIcons.login}</span>
          {!collapsed ? <span>{t('nav.login')}</span> : null}
        </NavLink>
      ) : (
        <Button
          type="button"
          variant="sidebar"
          className={`justify-start gap-3 !rounded-none !py-2.5 !font-medium ${collapsed ? '!justify-center !px-2' : ''}`}
          title={collapsed ? t('nav.logout') : undefined}
          onClick={() => {
            logout()
            toast.success('Logged out')
            navigate('/login')
            onNavigate?.()
          }}
        >
          <span className="text-slate-400 dark:text-slate-500">{navIcons.logout}</span>
          {!collapsed ? <span>{t('nav.logout')}</span> : null}
        </Button>
      )}
    </nav>
  )
}

export function MainLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const sessionUser = useAppStore((s) => s.auth.user)
  const effectiveRole = useEffectiveRole()
  const isAuthed = useAppStore(selectIsAuthenticated)
  const bootstrapFromApi = useAppStore((s) => s.bootstrapFromApi)
  const chromeTheme = useAppStore((s) => s.chromeTheme)
  const { t } = useI18n()

  useEffect(() => {
    if (!isApiMode() || !isAuthed) return
    const { clients, invoices, enquiries, quotations } = useAppStore.getState()
    if (
      clients.length > 0 &&
      invoices.length > 0 &&
      enquiries.length > 0 &&
      quotations.length > 0
    ) {
      return
    }
    void bootstrapFromApi().catch((e) => {
      console.error(e)
      toast.error('Could not load data from the server.')
    })
  }, [isAuthed, bootstrapFromApi])

  return (
    <div className="app-shell flex">
      <aside
        className={`relative sticky top-0 hidden h-svh min-h-0 shrink-0 flex-col border-r border-[var(--color-va-sidebar-border)] bg-[var(--color-va-sidebar)] text-slate-800 shadow-[1px_0_0_rgba(15,23,42,0.06)] dark:text-slate-100 md:flex ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <SidebarCollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
        <div
          className={`border-b border-[var(--color-va-sidebar-border)] px-4 py-5 ${
            collapsed ? 'flex items-center justify-center' : ''
          }`}
        >
          {!collapsed ? (
            <AppBrandMark size="sidebar" />
          ) : (
            <AppBrandMark size="compact" className="mx-auto" />
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-2 py-4">
          <NavItems collapsed={collapsed} />
        </div>
      </aside>

      <AnimatePresence>
        {mobileOpen ? (
          <motion.div
            className="fixed inset-0 z-40 md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <button
              type="button"
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="absolute left-0 top-0 flex h-full w-[280px] flex-col border-r border-[var(--color-va-sidebar-border)] bg-[var(--color-va-sidebar)] p-4 shadow-xl dark:text-slate-100"
            >
              <div className="mb-4 flex items-center justify-between border-b border-[var(--color-va-sidebar-border)] pb-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center border border-[var(--color-va-sidebar-border)] bg-[var(--color-va-blue)] text-sm font-bold text-white">
                    L
                  </div>
                  <span className="app-chrome-nav-heading text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--color-va-blue)] dark:text-blue-400">
                    Menu
                  </span>
                </div>
                <Button type="button" variant="ghost" onClick={() => setMobileOpen(false)}>
                  ✕
                </Button>
              </div>
              <NavItems onNavigate={() => setMobileOpen(false)} collapsed={false} />
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="app-shell-main flex min-w-0 flex-1 flex-col">
        <header className="app-chrome-header z-30 flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5 shadow-sm dark:border-slate-800 dark:bg-[#1e2130]">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              ☰
            </Button>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--color-va-blue)] dark:text-blue-400">
                {t('layout.overview')}
              </p>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('layout.console')}</p>
              {sessionUser ? (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {sessionUser.name} ·{' '}
                  <span className="font-medium capitalize">{effectiveRole ?? sessionUser.role ?? '—'}</span>
                </p>
              ) : null}
            </div>
          </div>
          <div className="text-xs text-slate-400">
            {import.meta.env.VITE_APP_VERSION || import.meta.env.VITE_GIT_SHA ? (
              <span className="mr-2 hidden font-mono text-[10px] sm:inline">
                v{import.meta.env.VITE_APP_VERSION || 'dev'}
                {import.meta.env.VITE_GIT_SHA
                  ? ` · ${String(import.meta.env.VITE_GIT_SHA).slice(0, 7)}`
                  : ''}
              </span>
            ) : null}
            {import.meta.env.VITE_API_BASE_URL ? (
              <span className="hidden border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:inline">
                {import.meta.env.VITE_API_BASE_URL}
              </span>
            ) : null}
          </div>
        </header>
        <main className="va-canvas min-w-0 flex-1 p-3 sm:p-4 md:p-6 lg:p-8">
          <div className="app-outlet-frame app-page">
            <AppBreadcrumbs />
            <OnboardingBanner />
            <NpsBanner />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
