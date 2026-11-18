import { useEffect, useMemo, useState } from 'react'
import { useChartColors } from '../theme/chartColors'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  LineChart,
  Line,
} from 'recharts'
import { motion } from 'framer-motion'
import { useAppStore } from '../store/useAppStore'
import { Card } from '../components/ui/Card'
import { computeRevenue, enquiryStatusCounts, revenueTrend } from '../utils/metrics'
import { canSeeEnquiry, canViewAllEnquiries } from '../utils/permissions'
import { useHydrated } from '../hooks/useHydrated'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'
import { Skeleton } from '../components/ui/Skeleton'
import { FaIcon } from '../components/ui/FaIcon'
import { Link } from 'react-router'
import { MyDayPanel } from '../components/dashboard/MyDayPanel'
import { apiAutomationSummary } from '../services/automationApi'
import { computeMyDayLocal, kpiDelta, localPeriods } from '../utils/dashboardInsights'
import { progressPct } from './targets/targetsShared'
import { selectEnabledModules } from '../utils/authSession'
import { isModuleEnabled } from '../utils/tenantModules'

const tooltipStyle = {
  borderRadius: 0,
  border: '1px solid #e2e8f0',
  boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
}

const STATUS_LABELS = ['New', 'In Progress', 'Quoted', 'Closed']

const DELTA_STYLE = {
  up: 'text-[var(--lcm-success-ink,#047857)]',
  down: 'text-[var(--lcm-danger-ink,#b91c1c)]',
  flat: 'text-[var(--lcm-text-muted)]',
  none: 'text-[var(--lcm-text-muted)]',
}
const DELTA_ARROW = { up: '▲', down: '▼', flat: '■', none: '' }

/** UX-06 — a KPI with what it means: the period it covers and how it compares. */
/** "6 of 10 this month (60%)" with a bar, when the team has a target for this figure (UX-14). */
function TargetLine({ actual, target, money }) {
  if (target == null) return null
  const pct = progressPct(actual, target)
  const fmt = (n) => (money ? `$${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : String(n ?? 0))
  return (
    <div className="mt-2">
      <p className="text-xs text-[var(--lcm-text)]">
        Target {fmt(target)} · <span className="font-semibold tabular-nums">{pct}%</span> reached
      </p>
      <div
        className="mt-1 h-1.5 bg-[var(--lcm-border)]"
        role="progressbar"
        aria-label={`${pct}% of this month's target`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(pct, 100)}
      >
        <div
          className={pct >= 100 ? 'h-1.5 bg-[var(--lcm-success,#059669)]' : 'h-1.5 bg-[var(--lcm-primary)]'}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
    </div>
  )
}

function StatCard({ title, value, icon, iconBg, delay = 0, period, delta, target = null }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
    >
      <Card flush className="overflow-hidden">
        <div className="flex items-start gap-4 p-6">
          <div
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-none border border-slate-200/80 text-xl shadow-inner ${iconBg}`}
            aria-hidden
          >
            <FaIcon icon={icon} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[var(--lcm-text-muted)]">{title}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">{value}</p>
            {period ? <p className="mt-1 text-xs text-[var(--lcm-text-muted)]">{period}</p> : null}
            {delta ? (
              <p className={`mt-0.5 text-xs font-semibold ${DELTA_STYLE[delta.direction]}`}>
                {DELTA_ARROW[delta.direction] ? <span aria-hidden>{DELTA_ARROW[delta.direction]} </span> : null}
                {delta.text}
              </p>
            ) : null}
            {target ? <TargetLine {...target} /> : null}
          </div>
        </div>
      </Card>
    </motion.div>
  )
}

function mapApiStatusCounts(raw) {
  const out = { New: 0, 'In Progress': 0, Quoted: 0, Closed: 0 }
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) {
    if (k in out) out[k] = Number(v) || 0
  }
  return out
}

export function DashboardPage() {
  const { c, tooltip: chartTooltip } = useChartColors()
  const hydrated = useHydrated()
  const role = useAppStore((s) => s.auth.user?.role)
  const userId = useAppStore((s) => s.auth.user?.id)
  const clients = useAppStore((s) => s.clients)
  const enquiries = useAppStore((s) => s.enquiries)
  const quotations = useAppStore((s) => s.quotations)
  const invoices = useAppStore((s) => s.invoices)
  const crmCounts = useAppStore((s) => s.crmCounts)

  const [apiSummary, setApiSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(isApiMode())
  const userName = useAppStore((s) => s.auth.user?.name)
  const enabledModules = useAppStore(selectEnabledModules)
  const isManager = role === 'admin' || role === 'boss'
  const showMyDay = role && role !== 'pricing'
  const [myDay, setMyDay] = useState(null)
  const [myDayLoading, setMyDayLoading] = useState(isApiMode())
  const [myDayError, setMyDayError] = useState(false)
  const [inboxPending, setInboxPending] = useState(null)

  useEffect(() => {
    if (!isApiMode() || !showMyDay) {
      setMyDayLoading(false)
      return undefined
    }
    let cancelled = false
    void crmApi
      .apiGetMyDay()
      .then((d) => !cancelled && setMyDay(d))
      .catch(() => !cancelled && setMyDayError(true))
      .finally(() => !cancelled && setMyDayLoading(false))
    if (isModuleEnabled(enabledModules, 'enquiries')) {
      void apiAutomationSummary()
        .then((d) => !cancelled && setInboxPending(Number(d?.counts?.pending) || 0))
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [showMyDay, enabledModules])

  useEffect(() => {
    if (!isApiMode()) {
      setSummaryLoading(false)
      return
    }
    let cancelled = false
    void crmApi
      .apiGetDashboardSummary()
      .then((data) => {
        if (!cancelled) setApiSummary(data)
      })
      .catch(() => {
        if (!cancelled) setApiSummary(null)
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const counts = apiSummary?.counts ?? crmCounts
  const useApi = isApiMode() && apiSummary

  const enquiriesScoped = useMemo(() => {
    if (!role || !userId) return enquiries
    if (canViewAllEnquiries(role)) return enquiries
    return enquiries.filter((e) => canSeeEnquiry(role, e, userId))
  }, [enquiries, role, userId])

  const showSalesKpis = role !== 'pricing'

  const revenue = useApi
    ? Number(apiSummary.revenuePaid) || 0
    : computeRevenue(invoices)
  const enc = useApi
    ? mapApiStatusCounts(apiSummary.enquiryByStatus)
    : enquiryStatusCounts(enquiriesScoped)
  const barData = useMemo(
    () =>
      STATUS_LABELS.map((name) => ({
        name,
        count: enc[name] ?? 0,
        fill: c(
          name === 'New'
            ? '#eab308'
            : name === 'In Progress'
              ? '#2563eb'
              : name === 'Quoted'
                ? '#8b5cf6'
                : '#10b981',
        ),
      })),
    [enc, c],
  )
  const trend = useApi && apiSummary.revenueTrend?.length ? apiSummary.revenueTrend : revenueTrend(invoices)
  const periods = useApi
    ? apiSummary.periods
    : localPeriods({ enquiries: enquiriesScoped, quotations, clients, invoices })
  const thisM = periods?.thisMonth
  const lastM = periods?.lastMonth
  const prevLabel = lastM?.label ? lastM.label.split(' ')[0] : 'last month'
  const localMyDay = useMemo(
    () =>
      isApiMode() || !showMyDay
        ? null
        : computeMyDayLocal({ enquiries, quotations, clients }, { userId, team: isManager }),
    [enquiries, quotations, clients, userId, isManager, showMyDay],
  )
  const greeting = (() => {
    const h = new Date().getHours()
    const first = String(userName || '').trim().split(/\s+/)[0]
    const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
    return first ? `${part}, ${first}` : part
  })()

  // API mode: do not wait on persist hydration — ProtectedRoute already validated the session.
  if (isApiMode() ? summaryLoading : !hydrated || summaryLoading) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Dashboard</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">Loading overview…</p>
        </div>
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--lcm-text,#0f172a)] md:text-3xl">
            <span className="sr-only">Dashboard: </span>
            {greeting}
          </h1>
          <p className="mt-1 text-sm text-[var(--lcm-text-muted,#556174)]">
            {showSalesKpis
              ? 'Here is what needs your attention, then how the business is doing.'
              : 'Enquiries assigned to you for pricing.'}
          </p>
        </div>
        {showSalesKpis ? (
          <div className="flex flex-wrap gap-2">
            <Link to="/enquiries/new" className="lcm-btn lcm-btn--primary inline-flex min-h-10 items-center bg-[var(--lcm-primary)] px-4 text-sm font-semibold text-[var(--lcm-primary-contrast)]">
              New enquiry
            </Link>
            <Link to="/quotations/new" className="lcm-btn lcm-btn--secondary inline-flex min-h-10 items-center border border-[var(--lcm-primary)] px-4 text-sm font-semibold text-[var(--lcm-text)]">
              New quotation
            </Link>
          </div>
        ) : (
          <Link to="/enquiries" className="lcm-btn lcm-btn--primary inline-flex min-h-10 items-center bg-[var(--lcm-primary)] px-4 text-sm font-semibold text-[var(--lcm-primary-contrast)]">
            Open my enquiries
          </Link>
        )}
      </div>

      {showMyDay ? (
        <MyDayPanel
          data={isApiMode() ? myDay : localMyDay}
          loading={isApiMode() && myDayLoading}
          error={isApiMode() && myDayError}
          inboxPending={inboxPending}
        />
      ) : null}

      {showSalesKpis ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-[var(--lcm-text)]">
            How the business is doing{thisM?.label ? ` · ${thisM.label}` : ''}
          </h2>
          {isManager && isApiMode() ? (
            <Link to="/targets" className="text-sm font-semibold underline">
              {thisM?.targets && Object.values(thisM.targets).some((v) => v != null)
                ? 'Edit monthly targets'
                : 'Set monthly targets'}
            </Link>
          ) : null}
        </div>
      ) : null}

      {showSalesKpis ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Clients · all time"
            value={counts?.clients ?? clients.length}
            period={thisM ? `${thisM.newClients} new this month` : null}
            delta={thisM ? kpiDelta(thisM.newClients, lastM?.newClients, { previousLabel: prevLabel }) : null}
            delay={0}
            icon="users"
            iconBg="bg-[var(--color-va-blue-soft)] text-[var(--color-va-blue)]"
          />
          <StatCard
            title="Enquiries · all time"
            value={counts?.enquiries ?? enquiriesScoped.length}
            period={thisM ? `${thisM.enquiries} this month` : null}
            delta={thisM ? kpiDelta(thisM.enquiries, lastM?.enquiries, { previousLabel: prevLabel }) : null}
            target={thisM?.targets ? { actual: thisM.enquiries, target: thisM.targets.enquiries } : null}
            delay={0.05}
            icon="envelope"
            iconBg="bg-gradient-to-br from-amber-100 to-amber-50 text-amber-700 dark:from-amber-900/40 dark:to-amber-900/20 dark:text-amber-300"
          />
          <StatCard
            title="Quotations · all time"
            value={counts?.quotations ?? quotations.length}
            period={thisM ? `${thisM.quotations} this month` : null}
            delta={thisM ? kpiDelta(thisM.quotations, lastM?.quotations, { previousLabel: prevLabel }) : null}
            target={thisM?.targets ? { actual: thisM.quotations, target: thisM.targets.quotations } : null}
            delay={0.1}
            icon="file-lines"
            iconBg="bg-gradient-to-br from-emerald-100 to-emerald-50 text-emerald-700 dark:from-emerald-900/40 dark:to-emerald-900/20 dark:text-emerald-300"
          />
          <StatCard
            title="Paid revenue · all time"
            value={`$${revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
            period={
              thisM
                ? `$${Number(thisM.revenuePaid || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} this month`
                : null
            }
            delta={
              thisM ? kpiDelta(thisM.revenuePaid, lastM?.revenuePaid, { money: true, previousLabel: prevLabel }) : null
            }
            target={
              thisM?.targets ? { actual: thisM.revenuePaid, target: thisM.targets.revenuePaid, money: true } : null
            }
            delay={0.15}
            icon="file-invoice-dollar"
            iconBg="bg-gradient-to-br from-rose-100 to-rose-50 text-rose-700 dark:from-rose-900/40 dark:to-rose-900/20 dark:text-rose-300"
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard
            title="Assigned to you"
            value={counts?.enquiries ?? enquiriesScoped.length}
            period={thisM ? `${thisM.enquiries} new this month` : 'All time'}
            delta={thisM ? kpiDelta(thisM.enquiries, lastM?.enquiries, { previousLabel: prevLabel }) : null}
            delay={0}
            icon="envelope"
            iconBg="bg-gradient-to-br from-violet-100 to-violet-50 text-violet-800 dark:from-violet-900/40 dark:to-violet-900/20 dark:text-violet-200"
          />
          <StatCard
            title="In progress"
            value={enc['In Progress'] ?? enquiriesScoped.filter((e) => e.status === 'In Progress').length}
            delay={0.05}
            icon="hourglass-half"
            iconBg="bg-gradient-to-br from-amber-100 to-amber-50 text-amber-800 dark:from-amber-900/40 dark:to-amber-900/20 dark:text-amber-200"
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Enquiries by status"
          subtitle={showSalesKpis ? 'All enquiries, by where they are now' : 'Your assigned enquiries, by stage'}
          accent="from-[var(--color-va-blue)] via-blue-400 to-amber-400"
        >
          <div className="h-72 w-full -mx-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} barSize={32}>
                <CartesianGrid strokeDasharray="3 3" stroke={c('#e2e8f0')} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: c('#64748b') }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: c('#64748b') }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: c('rgba(37, 99, 235, 0.06)') }} contentStyle={{ ...tooltipStyle, ...(chartTooltip || {}) }} />
                <Bar dataKey="count" radius={[0, 0, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {showSalesKpis ? (
          <Card title="Paid revenue by month" subtitle="Invoices marked paid, last 6 months" accent="from-emerald-400 via-[var(--color-va-blue)] to-blue-600">
            <div className="h-72 w-full -mx-1">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke={c('#e2e8f0')} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: c('#64748b') }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: c('#64748b') }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ ...tooltipStyle, ...(chartTooltip || {}) }} />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    stroke={c('#2563eb')}
                    strokeWidth={3}
                    dot={{ r: 3, fill: c('#2563eb'), strokeWidth: 2, stroke: c('#fff') }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        ) : (
          <Card title="Pricing workspace" subtitle="Use Enquiries to open assigned leads and add line-item prices." accent="from-violet-500 to-slate-700">
            <p className="p-6 text-sm text-slate-600 dark:text-slate-400">
              You see the enquiries your sales team assigns to you. Open one and choose Price to add one or more price options per line.
            </p>
          </Card>
        )}
      </div>
    </div>
  )
}
