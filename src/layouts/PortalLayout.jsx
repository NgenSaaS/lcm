import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { Button } from '../components/ui/Button'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { PORTAL_NAV, PortalNavIcon } from '../pages/portal/portalNav'
import { selectEnabledModules } from '../utils/authSession'
import { isModuleEnabled } from '../utils/tenantModules'
import { useI18n } from '../i18n/I18nProvider'
import { I18N_LANGUAGES } from '../i18n/languages'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'

export function PortalLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useI18n()
  const user = useAppStore((s) => s.auth.user)
  const locale = useAppStore((s) => s.locale)
  const enabledLocales = useAppStore((s) => s.enabledLocales)
  const setI18nLocale = useAppStore((s) => s.setI18nLocale)
  const enabledModules = useAppStore(selectEnabledModules)
  const logout = useAppStore((s) => s.logout)
  const portalOn = isModuleEnabled(enabledModules, 'client_portal')
  const [kpis, setKpis] = useState({ enquiries: 0, quotations: 0, invoices: 0, shipments: 0 })

  const showKpis = [
    '/portal',
    '/portal/enquiries',
    '/portal/quotations',
    '/portal/invoices',
    '/portal/shipments',
    '/portal/reports',
  ].includes(location.pathname)

  useEffect(() => {
    if (!isApiMode() || !portalOn) return
    let cancelled = false
    void (async () => {
      try {
        const [reports, shipments] = await Promise.all([
          crmApi.apiPortalReportsData().catch(() => null),
          crmApi.apiPortalShipments().catch(() => []),
        ])
        if (cancelled) return
        setKpis({
          enquiries: Array.isArray(reports?.enquiries) ? reports.enquiries.length : 0,
          quotations: Array.isArray(reports?.quotations) ? reports.quotations.length : 0,
          invoices: Array.isArray(reports?.invoices) ? reports.invoices.length : 0,
          shipments: Array.isArray(shipments) ? shipments.length : 0,
        })
      } catch {
        /* ignore */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [portalOn])

  function onLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  const localeOptions = I18N_LANGUAGES.filter((l) => enabledLocales.includes(l.code))

  return (
    <div className="flex min-h-svh flex-col bg-[var(--lcm-bg,#f1f5f9)] text-[var(--lcm-text,#0f172a)] dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-surface,#ffffff)]/95 backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/95">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <AppBrandMark size="portal" />
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--lcm-primary,var(--color-va-blue))]">
                {t('portal.tagline')} · {t('portal.viewOnly')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <label className="sr-only" htmlFor="portal-locale">
                {t('portal.language')}
              </label>
              <select
                id="portal-locale"
                className="rounded-none border border-[var(--lcm-border,#cbd5e1)] bg-[var(--lcm-surface,#fff)] px-2 py-1.5 text-xs font-medium text-[var(--lcm-text,#334155)] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                value={locale}
                onChange={(e) => setI18nLocale(e.target.value)}
              >
                {localeOptions.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.native}
                  </option>
                ))}
              </select>
              {user?.email ? (
                <span className="hidden max-w-[14rem] truncate rounded-none border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-table-header,#f8fafc)] px-2.5 py-1.5 text-xs font-medium text-[var(--lcm-text-muted,#64748b)] sm:inline-block dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {user.email}
                </span>
              ) : null}
              <Button type="button" variant="ghost" onClick={onLogout}>
                {t('portal.signOut')}
              </Button>
            </div>
          </div>
          {portalOn ? (
            <nav
              className="-mx-1 flex gap-1 overflow-x-auto pb-3"
              aria-label={t('portal.tagline')}
            >
              {PORTAL_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-2 rounded-none border px-3 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? 'border-[var(--lcm-primary,var(--color-va-blue))] bg-[var(--lcm-primary-soft,var(--color-va-blue-soft))] text-[var(--lcm-primary,var(--color-va-blue))]'
                        : 'border-transparent text-[var(--lcm-text,#334155)] hover:border-[var(--lcm-border,#cbd5e1)] hover:bg-[var(--lcm-table-header,#f8fafc)] dark:text-slate-200 dark:hover:bg-slate-800'
                    }`
                  }
                  data-tour={`portal-nav${item.to.replace(/^\/portal/, '').replace(/\//g, '-') || '-home'}`}
                >
                  <PortalNavIcon name={item.icon} />
                  {t(item.labelKey)}
                </NavLink>
              ))}
            </nav>
          ) : null}
        </div>
      </header>

      {portalOn && showKpis ? (
        <div className="border-b border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-surface,#ffffff)] dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px bg-[var(--lcm-border,#e2e8f0)] sm:grid-cols-4 dark:bg-slate-700">
            {[
              { key: 'enquiries', value: kpis.enquiries, label: t('portal.kpi.enquiries') },
              { key: 'quotations', value: kpis.quotations, label: t('portal.kpi.quotations') },
              { key: 'invoices', value: kpis.invoices, label: t('portal.kpi.invoices') },
              { key: 'shipments', value: kpis.shipments, label: t('portal.kpi.shipments') },
            ].map((k) => (
              <div
                key={k.key}
                className="bg-[var(--lcm-surface,#ffffff)] px-4 py-3 dark:bg-slate-900"
              >
                <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--lcm-text-muted,#64748b)]">
                  {k.label}
                </p>
                <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--lcm-text,#0f172a)] dark:text-white">
                  {k.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-3 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  )
}
