import { useEffect, useMemo, useState } from 'react'
import { useChartColors } from '../../theme/chartColors'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { isApiMode } from '../../services/apiMode'
import { apiPortalReportsData } from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import {
  REPORT_PRESETS,
  executiveKpis,
  enquiriesByField,
  filterByRange,
  formatRangeSubtitle,
  getRangeFromPreset,
  invoicesByPaymentStatus,
  monthlyTrend,
  quotationsByStatus,
  rowsToCsv,
  downloadCsv,
} from '../../utils/reporting'
import { PortalApiRequired } from './PortalApiRequired'
import { PortalPageHeader } from './PortalPageHeader'
import { useI18n } from '../../i18n/I18nProvider'

function Kpi({ label, value }) {
  return (
    <div className="rounded-none border border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-surface,#ffffff)] p-4 dark:border-slate-600 dark:bg-slate-900/50">
      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--lcm-text-muted,#64748b)]">{label}</p>
      <p className="mt-1 text-xl font-bold text-[var(--lcm-text,#0f172a)] dark:text-white">{value}</p>
    </div>
  )
}

export function PortalReportsPage() {
  const { c } = useChartColors()
  const { t } = useI18n()
  const [bundle, setBundle] = useState(null)
  const [loading, setLoading] = useState(true)
  const [preset, setPreset] = useState('ytd')

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        setBundle(await apiPortalReportsData())
      } catch (e) {
        toast.error(e?.message || 'Could not load report data')
        setBundle(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const range = useMemo(() => getRangeFromPreset(preset), [preset])

  const { enquiries, quotations, invoices } = useMemo(() => {
    if (!bundle) return { enquiries: [], quotations: [], invoices: [] }
    return {
      enquiries: filterByRange(bundle.enquiries || [], range),
      quotations: filterByRange(bundle.quotations || [], range),
      invoices: filterByRange(bundle.invoices || [], range),
    }
  }, [bundle, range])

  const kpis = useMemo(
    () =>
      executiveKpis({
        clients: [],
        enquiries,
        quotations,
        invoices,
        range,
        salesUserId: null,
        salesTeamUsers: [],
      }),
    [enquiries, quotations, invoices, range],
  )

  const trend = useMemo(() => monthlyTrend(enquiries, quotations, invoices, range), [enquiries, quotations, invoices, range])
  const enquiryStatus = useMemo(() => enquiriesByField(enquiries, 'status').slice(0, 8), [enquiries])
  const quoteStatus = useMemo(() => quotationsByStatus(quotations), [quotations])
  const invoicePay = useMemo(() => invoicesByPaymentStatus(invoices), [invoices])

  function exportSummary() {
    const rows = [
      { metric: 'Enquiries', value: kpis.enquiries },
      { metric: 'Quotations', value: kpis.quotations },
      { metric: 'Invoices', value: kpis.invoices },
      { metric: 'Quoted value', value: kpis.quotedValue },
      { metric: 'Collected', value: kpis.collected },
      { metric: 'Outstanding', value: kpis.outstanding },
    ]
    downloadCsv(rowsToCsv(rows, ['metric', 'value']), `portal-report-${preset}.csv`)
    toast.success('Report exported')
  }

  if (!isApiMode()) return <PortalApiRequired title="Reports" />
  if (loading) return <Skeleton className="h-96" />

  return (
    <div className="space-y-6">
      <PortalPageHeader
        title={t('portal.reports.title')}
        subtitle={formatRangeSubtitle(range)}
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted,#64748b)]" htmlFor="portal-report-preset">
                Period
              </label>
              <Select id="portal-report-preset" value={preset} onChange={(e) => setPreset(e.target.value)}>
                {REPORT_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="button" variant="outline" onClick={exportSummary}>
              Export CSV
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi label="Enquiries" value={kpis.enquiries} />
        <Kpi label="Quotations" value={kpis.quotations} />
        <Kpi label="Invoices" value={kpis.invoices} />
        <Kpi label="Quoted value" value={kpis.quotedValue?.toLocaleString?.() ?? kpis.quotedValue} />
        <Kpi label="Collected" value={kpis.collected?.toLocaleString?.() ?? kpis.collected} />
        <Kpi label="Outstanding" value={kpis.outstanding?.toLocaleString?.() ?? kpis.outstanding} />
      </div>

      <Card title="Activity trend" accent="from-[var(--lcm-primary,#2563eb)] to-slate-800">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="enquiries" stroke={c('#2563eb')} name="Enquiries" />
              <Line type="monotone" dataKey="quotations" stroke={c('#0f766e')} name="Quotations" />
              <Line type="monotone" dataKey="revenue" stroke={c('#059669')} name="Paid revenue" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Enquiries by status" accent="from-[var(--lcm-primary,#2563eb)] to-slate-800">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={enquiryStatus}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill={c('#2563eb')} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Quotations by status" accent="from-teal-600 to-slate-800">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={quoteStatus}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill={c('#0f766e')} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Invoices by payment status" accent="from-amber-500 to-slate-800">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={invoicePay}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count" fill={c('#d97706')} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  )
}
