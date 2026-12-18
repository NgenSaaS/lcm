import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { useAppStore } from '../store/useAppStore'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canAccessSettings, canAccessBulkImport } from '../utils/permissions'
import { Button } from '../components/ui/Button'
import { FaIcon } from '../components/ui/FaIcon'
import { navIcons } from '../components/ui/NavIcons'
import { toast } from 'sonner'
import { isApiMode } from '../services/apiMode'
import { AppBreadcrumbs } from '../components/navigation/AppBreadcrumbs'
import { OnboardingBanner } from '../components/OnboardingBanner'
import { NpsBanner } from '../components/NpsBanner'
import { useI18n } from '../i18n/I18nProvider.jsx'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { SidebarCollapseToggle } from '../components/navigation/SidebarCollapseToggle'
import {
  isWorkspacelessPlatformAdmin,
  selectEnabledModules,
  selectIsAuthenticated,
  selectIsPlatformAdmin,
} from '../utils/authSession'
import { isModuleEnabled, moduleForPath } from '../utils/tenantModules'
import { ThemeQuickSwitch } from '../components/theme/ThemeQuickSwitch'
import { TrialTimer } from '../components/billing/TrialTimer'
import { NotificationBell } from '../components/automation/NotificationBell'
import { useMotion } from '../theme/useMotion'
import { isDemoMode } from '../utils/demoMode'
import { groupNavItems, readAdminOpen, writeAdminOpen } from './sidebarNav'
import { ImpersonationBanner } from '../components/impersonation/ImpersonationBanner'

const navDef = [
  { to: '/platform', labelKey: 'nav.platform', icon: 'platform', roles: ['admin', 'sales', 'pricing', 'boss'], platformAdminOnly: true },
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: 'dashboard', roles: ['admin', 'sales', 'pricing', 'boss'] },
  { to: '/reports', labelKey: 'nav.reports', icon: 'reports', roles: ['admin', 'boss'], module: 'reports' },
  { to: '/shipments', labelKey: 'nav.shipments', icon: 'shipments', roles: ['admin', 'boss'], module: 'shipments' },
  { to: '/customs', labelKey: 'nav.customs', icon: 'customs', roles: ['admin', 'sales', 'boss'], module: 'customs_partner' },
  { to: '/compliance', labelKey: 'nav.compliance', icon: 'compliance', roles: ['admin', 'sales', 'boss'], module: 'compliance_toolkit' },
  { to: '/clients', labelKey: 'nav.clients', icon: 'clients', roles: ['admin', 'sales', 'boss'], module: 'clients' },
  { to: '/enquiries', labelKey: 'nav.enquiries', icon: 'enquiries', roles: ['admin', 'sales', 'pricing', 'boss'], module: 'enquiries' },
  { to: '/automation/inbox', labelKey: 'nav.automationInbox', icon: 'inbox', roles: ['admin', 'sales', 'boss'], module: 'enquiries' },
  { to: '/automation/channels', labelKey: 'nav.automationChannels', icon: 'channels', roles: ['admin', 'sales', 'boss'], module: 'enquiries' },
  { to: '/automation/policies', labelKey: 'nav.automationPolicies', icon: 'automation', roles: ['admin', 'boss'], module: 'enquiries' },
  { to: '/ingest', labelKey: 'nav.ingest', icon: 'ingest', roles: ['admin', 'sales', 'boss'], module: 'doc_ingest' },
  { to: '/quotations', labelKey: 'nav.quotations', icon: 'quotations', roles: ['admin', 'sales', 'boss'], module: 'quotations' },
  { to: '/invoices', labelKey: 'nav.invoices', icon: 'invoices', roles: ['admin', 'sales', 'boss'], module: 'invoices' },
  { to: '/recently-deleted', labelKey: 'nav.recentlyDeleted', icon: 'recentlyDeleted', roles: ['admin', 'sales', 'pricing', 'boss'] },
  { to: '/targets', labelKey: 'nav.targets', icon: 'targets', roles: ['admin', 'boss'] },
  { to: '/accounting/settings', labelKey: 'nav.accounting', icon: 'accounting', roles: ['admin', 'boss'], module: 'accounting_sync' },
  // One entry for bulk import: the upload page links to past jobs, and the item stays active on /import/*.
  { to: '/import/upload', labelKey: 'nav.dataImport', icon: 'import', roles: ['admin'], module: 'bulk_import', activePrefix: '/import' },
  { to: '/users', labelKey: 'nav.users', icon: 'users', roles: ['admin', 'boss'] },
  { to: '/email-templates', labelKey: 'nav.emailTemplates', icon: 'mail', roles: ['admin', 'boss'], module: 'email_templates' },
  { to: '/help', labelKey: 'nav.help', icon: 'help', roles: ['admin', 'sales', 'pricing', 'boss'] },
  { to: '/security', labelKey: 'nav.security', icon: 'security', roles: ['boss'] },
  { to: '/audit-logs', labelKey: 'nav.auditLogs', icon: 'audit', roles: ['boss'] },
  { to: '/settings', labelKey: 'nav.settings', icon: 'settings', roles: ['boss'] },
]

function isNavActive(pathname, item) {
  const itemTo = typeof item === 'string' ? item : item.to
  if (itemTo === '/dashboard') return pathname === '/dashboard'
  const prefix = typeof item === 'string' ? null : item.activePrefix
  if (prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`))) return true
  return pathname === itemTo || pathname.startsWith(`${itemTo}/`)
}

function canSeeNavItem(item, role, isSuperUser, isPlatformAdmin, enabledModules, workspaceless) {
  if (item.platformAdminOnly) return Boolean(isPlatformAdmin)
  if (workspaceless) return false
  const moduleCode = item.module || moduleForPath(item.to)
  if (!isModuleEnabled(enabledModules, moduleCode)) return false
  if (item.to === '/settings' || item.to === '/security' || item.to === '/audit-logs') {
    return canAccessSettings(role, isSuperUser)
  }
  if (item.to === '/import/upload') {
    return canAccessBulkImport(role, isSuperUser)
  }
  return role ? item.roles.includes(role) : true
}

function NavItems({ onNavigate, collapsed }) {
  const isAuthed = useAppStore(selectIsAuthenticated)
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const workspaceless = useAppStore(
    (s) => isApiMode() && isWorkspacelessPlatformAdmin(s.auth.user),
  )
  const enabledModules = useAppStore(selectEnabledModules)
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const navigate = useNavigate()
  const logout = useAppStore((s) => s.logout)
  const location = useLocation()
  const { t } = useI18n()

  const visible = navDef.filter((item) =>
    canSeeNavItem(item, role, isSuperUser, isPlatformAdmin, enabledModules, workspaceless),
  )
  const { groups, footer } = groupNavItems(visible)

  const adminGroup = groups.find((g) => g.collapsible)
  const onAdminPage = Boolean(adminGroup?.items.some((item) => isNavActive(location.pathname, item)))
  const [adminOpen, setAdminOpen] = useState(readAdminOpen)
  // The app tour points at admin items too, so it asks the group to open.
  useEffect(() => {
    const open = () => setAdminOpen(true)
    window.addEventListener('lcm:nav-expand-all', open)
    return () => window.removeEventListener('lcm:nav-expand-all', open)
  }, [])

  const navItemBase =
    'app-chrome-nav-item lcm-transition group flex cursor-pointer items-center gap-3 border-l-[3px] px-3 text-sm font-medium'
  const navItemSizing = { minHeight: 'var(--lcm-density-control-h)' }
  const navItemState = (active) =>
    active
      ? 'border-[var(--lcm-primary)] bg-[var(--lcm-sidebar-active)] text-[var(--lcm-sidebar-active-text)]'
      : 'border-transparent text-[var(--lcm-sidebar-text-muted)] hover:bg-[var(--lcm-sidebar-hover)] hover:text-[var(--lcm-sidebar-text)]'

  const linkClass = (item) =>
    `${navItemBase} ${navItemState(isNavActive(location.pathname, item))} ${
      collapsed ? 'justify-center px-2' : ''
    }`
  const iconClass =
    'text-[var(--lcm-sidebar-text-muted)] group-aria-[current=page]:text-[var(--lcm-sidebar-active-text)]'
  const navHeadingClass =
    'app-chrome-nav-heading mb-1 px-3 text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--lcm-sidebar-brand)]'

  const renderItem = (item) => {
    const active = isNavActive(location.pathname, item)
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={onNavigate}
        className={linkClass(item)}
        style={navItemSizing}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? t(item.labelKey) : undefined}
        data-tour={`nav${item.to.replace(/\//g, '-')}`}
        data-testid={`nav-${item.to.replace(/^\//, '').replace(/\//g, '-')}`}
      >
        <span className={iconClass}>{navIcons[item.icon]}</span>
        {!collapsed ? <span>{t(item.labelKey)}</span> : null}
      </Link>
    )
  }

  return (
    <nav className={`flex flex-col ${collapsed ? 'items-stretch' : ''}`} data-testid="app-sidebar-nav">
      {groups.map((group, gi) => {
        const isAdmin = Boolean(group.collapsible)
        const open = !isAdmin || collapsed || adminOpen || onAdminPage
        const listId = `nav-group-${group.id}`
        return (
          <div key={group.id} className={gi > 0 ? 'mt-5' : ''} data-testid={`nav-group-${group.id}`}>
            {collapsed ? (
              gi > 0 ? <div className="mb-2 border-t border-[var(--lcm-sidebar-border)]" /> : null
            ) : isAdmin ? (
              <button
                type="button"
                className={`${navHeadingClass} app-chrome-nav-group-toggle flex w-full cursor-pointer items-center justify-between border-0 bg-transparent py-1 text-left`}
                aria-expanded={open}
                aria-controls={listId}
                disabled={onAdminPage}
                onClick={() => {
                  const next = !adminOpen
                  setAdminOpen(next)
                  writeAdminOpen(next)
                }}
                data-testid="nav-group-admin-toggle"
              >
                <span>{t(group.labelKey)}</span>
                <span aria-hidden="true" className="text-sm font-light leading-none">{open ? '−' : '+'}</span>
              </button>
            ) : group.labelKey ? (
              <p className={navHeadingClass}>{t(group.labelKey)}</p>
            ) : null}
            {open ? (
              <div id={listId} className="app-nav-list flex flex-col gap-0">
                {group.items.map(renderItem)}
              </div>
            ) : null}
          </div>
        )
      })}

      {!collapsed ? (
        <p className={`${navHeadingClass} mt-6`}>{t('nav.account')}</p>
      ) : (
        <div className="my-3 border-t border-[var(--lcm-sidebar-border)]" />
      )}
      {footer.map(renderItem)}
      {!isAuthed ? (
        <NavLink
          to="/login"
          onClick={onNavigate}
          style={navItemSizing}
          className={({ isActive }) =>
            `${navItemBase} ${navItemState(isActive)} ${collapsed ? 'justify-center' : ''}`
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
          className={`justify-start gap-3 !font-medium ${collapsed ? '!justify-center !px-2' : ''}`}
          title={collapsed ? t('nav.logout') : undefined}
          data-testid="nav-logout"
          onClick={() => {
            logout()
            toast.success('Logged out')
            navigate('/login')
            onNavigate?.()
          }}
        >
          <span className="text-[var(--lcm-sidebar-text-muted)]">{navIcons.logout}</span>
          {!collapsed ? <span>{t('nav.logout')}</span> : null}
        </Button>
      )}
    </nav>
  )
}

export function MainLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  /** null until the setup banner reports whether it is showing. */
  const [onboardingVisible, setOnboardingVisible] = useState(null)
  const sessionUser = useAppStore((s) => s.auth.user)
  const effectiveRole = useEffectiveRole()
  const isAuthed = useAppStore(selectIsAuthenticated)
  const bootstrapFromApi = useAppStore((s) => s.bootstrapFromApi)
  const crmShellReady = useAppStore((s) => s.crmShellReady)
  /** Platform operators without a workspace have no tenant data to load or notify about. */
  const workspaceless = isApiMode() && isWorkspacelessPlatformAdmin(sessionUser)
  const motionCfg = useMotion()
  const { t } = useI18n()

  useEffect(() => {
    if (!isApiMode() || !isAuthed || crmShellReady || workspaceless) return
    void bootstrapFromApi().catch((e) => {
      console.error(e)
      if (e?.response?.status === 401) {
        useAppStore.getState().logout()
        return
      }
      toast.error('Could not load data from the server.')
    })
  }, [isAuthed, bootstrapFromApi, crmShellReady, workspaceless])

  return (
    <div className="app-shell flex">
      <aside
        className={`app-chrome-sidebar lcm-elev-sm relative sticky top-0 hidden h-svh min-h-0 shrink-0 flex-col border-r border-[var(--lcm-sidebar-border)] bg-[var(--lcm-sidebar)] text-[var(--lcm-sidebar-text)] md:flex ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <SidebarCollapseToggle collapsed={collapsed} onClick={() => setCollapsed((c) => !c)} />
        <div
          className={`border-b border-[var(--lcm-sidebar-border)] px-4 py-5 ${
            collapsed ? 'flex items-center justify-center' : ''
          }`}
        >
          {!collapsed ? (
            <AppBrandMark size="sidebar" />
          ) : (
            <AppBrandMark size="compact" className="mx-auto" />
          )}
        </div>
        <div className="lcm-scrollbar-sidebar flex-1 overflow-y-auto px-2 py-4">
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
              className="absolute inset-0 bg-[var(--lcm-overlay)] backdrop-blur-sm"
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: motionCfg.medium, ease: motionCfg.ease }}
              className="app-chrome-sidebar lcm-elev-lg absolute left-0 top-0 flex h-full w-[280px] flex-col border-r border-[var(--lcm-sidebar-border)] bg-[var(--lcm-sidebar)] p-4 text-[var(--lcm-sidebar-text)]"
            >
              <div className="mb-4 flex shrink-0 items-center justify-between border-b border-[var(--lcm-sidebar-border)] pb-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center border border-[var(--lcm-sidebar-border)] bg-[var(--lcm-primary)] text-sm font-bold text-[var(--lcm-primary-contrast)]">
                    L
                  </div>
                  <span className="app-chrome-nav-heading text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--lcm-sidebar-brand)]">
                    Menu
                  </span>
                </div>
                <Button type="button" variant="ghost" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                  <FaIcon icon="xmark" />
                </Button>
              </div>
              <div className="lcm-scrollbar-sidebar min-h-0 flex-1 overflow-y-auto">
                <NavItems onNavigate={() => setMobileOpen(false)} collapsed={false} />
              </div>
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="app-shell-main flex min-w-0 flex-1 flex-col">
        <ImpersonationBanner />
        <header className="app-chrome-header lcm-elev-sm z-30 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--lcm-border)] bg-[var(--lcm-header)] px-4 py-3.5 text-[var(--lcm-header-text)]">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <FaIcon icon="bars" />
            </Button>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--lcm-primary)]">
                {t('layout.overview')}
              </p>
              <p className="text-sm font-semibold text-[var(--lcm-header-text)]">{t('layout.console')}</p>
              {sessionUser ? (
                <p className="mt-0.5 text-xs text-[var(--lcm-header-text-muted)]">
                  {sessionUser.name} ·{' '}
                  <span className="font-medium capitalize">{effectiveRole ?? sessionUser.role ?? '—'}</span>
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--lcm-header-text-muted)]">
            {import.meta.env.VITE_APP_VERSION || import.meta.env.VITE_GIT_SHA ? (
              <span className="hidden font-mono text-[10px] sm:inline">
                v{import.meta.env.VITE_APP_VERSION || 'dev'}
                {import.meta.env.VITE_GIT_SHA
                  ? ` · ${String(import.meta.env.VITE_GIT_SHA).slice(0, 7)}`
                  : ''}
              </span>
            ) : null}
            {(() => {
              const apiBase = String(import.meta.env.VITE_API_BASE_URL || '').trim()
              if (!apiBase || !/^https?:\/\//i.test(apiBase)) return null
              return (
                <span className="hidden border border-[var(--lcm-border)] bg-[var(--lcm-table-header)] px-2 py-1 font-mono text-[10px] text-[var(--lcm-text-muted)] lg:inline">
                  {apiBase}
                </span>
              )
            })()}
            <TrialTimer />
            {isApiMode() && !isDemoMode() && !workspaceless ? <NotificationBell /> : null}
            {!isDemoMode() ? <ThemeQuickSwitch /> : null}
          </div>
        </header>
        <main className="va-canvas min-w-0 flex-1 p-3 sm:p-4 md:p-6 lg:p-8">
          <div className="app-outlet-frame app-page">
            <AppBreadcrumbs />
            {!isDemoMode() ? (
              <>
                <OnboardingBanner onVisibleChange={setOnboardingVisible} />
                {/* One banner at a time: the survey waits until setup is done or dismissed. */}
                <NpsBanner suppressed={onboardingVisible !== false} />
              </>
            ) : null}
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
