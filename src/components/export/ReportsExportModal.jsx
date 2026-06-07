import { useState } from 'react'
import { format } from 'date-fns'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { downloadExcelCsv, REPORT_PRESETS } from '../../services/crmExport'
import { getSalesTeamUsers } from '../../utils/reporting'
import { toast } from 'sonner'

/** Management report pack export with date + sales rep filters. */
export function ReportsExportModal({
  open,
  onClose,
  users = [],
  kpis,
  salesLeaderboard = [],
  topClients = [],
  rangeSubtitle,
  salesFocusLabel,
}) {
  const [rangeMode, setRangeMode] = useState('preset')
  const [preset, setPreset] = useState('ytd')
  const [fromStr, setFromStr] = useState('')
  const [toStr, setToStr] = useState('')
  const [salesUserId, setSalesUserId] = useState('')
  const [busy, setBusy] = useState(false)
  const salesTeam = getSalesTeamUsers(users)

  async function onConfirm() {
    setBusy(true)
    try {
      const period =
        rangeMode === 'custom' && (fromStr || toStr)
          ? `${fromStr || '…'} to ${toStr || '…'}`
          : REPORT_PRESETS.find((p) => p.value === preset)?.label || preset

      const staff = salesUserId ? salesTeam.find((u) => u.id === salesUserId)?.name || 'Selected rep' : 'All team'

      const summary = [
        { Section: 'Executive summary', Metric: 'Report period', Value: period },
        { Section: 'Executive summary', Metric: 'Sales focus', Value: staff },
        { Section: 'Executive summary', Metric: 'New clients', Value: kpis.newClients },
        { Section: 'Executive summary', Metric: 'Enquiries', Value: kpis.enquiries },
        { Section: 'Executive summary', Metric: 'Quotations', Value: kpis.quotations },
        { Section: 'Executive summary', Metric: 'Invoices', Value: kpis.invoices },
        { Section: 'Executive summary', Metric: 'Pipeline value', Value: kpis.pipelineValue?.toFixed?.(2) ?? kpis.pipelineValue },
        { Section: 'Executive summary', Metric: 'Quoted value', Value: kpis.quotedValue?.toFixed?.(2) ?? kpis.quotedValue },
        { Section: 'Executive summary', Metric: 'Collected', Value: kpis.collected?.toFixed?.(2) ?? kpis.collected },
        { Section: 'Executive summary', Metric: 'Outstanding', Value: kpis.outstanding?.toFixed?.(2) ?? kpis.outstanding },
        { Section: 'Executive summary', Metric: 'Conversion rate %', Value: kpis.conversionRate },
      ]

      const leaderboard = (salesLeaderboard || [])
        .filter((r) => !salesUserId || r.userId === salesUserId)
        .map((r) => ({
          Section: 'Sales team',
          'Sales person': r.name,
          Email: r.email,
          Role: r.role,
          Enquiries: r.enquiries,
          Quotations: r.quotations,
          Invoices: r.invoices,
          Clients: r.distinctClientsWithEnquiries,
          'Pipeline value': r.pipelineValue,
          'Won quote value': r.wonQuoteValue,
          'Collected revenue': r.collectedRevenue,
          'Conversion %': r.conversionRate,
        }))

      const clients = (topClients || []).map((r) => ({
        Section: 'Top clients',
        Client: r.name,
        'Paid revenue': r.revenue,
      }))

      const rows = [...summary, ...leaderboard, ...clients]
      downloadExcelCsv(`management-report-${format(new Date(), 'yyyy-MM-dd')}`, rows)
      toast.success(`Exported ${rows.length} rows (current on-screen metrics for ${rangeSubtitle}; ${salesFocusLabel})`)
      onClose()
    } catch (e) {
      toast.error(e?.message || 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title="Export management report" onClose={onClose}>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        Downloads an Excel-friendly file with executive KPIs, sales team leaderboard, and top clients using plain-language
        column headings. Apply filters on the Reports page first, then export what you see.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">Period label (for file notes)</label>
          <Select value={rangeMode} onChange={(e) => setRangeMode(e.target.value)}>
            <option value="preset">Preset</option>
            <option value="custom">Custom</option>
          </Select>
        </div>
        {rangeMode === 'preset' ? (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Preset</label>
            <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
              {REPORT_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">From</label>
              <Input type="date" value={fromStr} onChange={(e) => setFromStr(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">To</label>
              <Input type="date" value={toStr} onChange={(e) => setToStr(e.target.value)} />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-600">Include sales rows for</label>
          <Select value={salesUserId} onChange={(e) => setSalesUserId(e.target.value)}>
            <option value="">All sales team</option>
            {salesTeam.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Current view: {rangeSubtitle}. {salesFocusLabel}. Re-run filters on the page before export for matching numbers.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => void onConfirm()}>
          {busy ? 'Exporting…' : 'Download Excel file'}
        </Button>
      </div>
    </Modal>
  )
}
