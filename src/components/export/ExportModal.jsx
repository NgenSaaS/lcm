import { useState } from 'react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { LIST_EXPORT_KINDS, resolveExportRange, runListExport, REPORT_PRESETS } from '../../services/crmExport'
import { getSalesTeamUsers } from '../../utils/reporting'
import { toast } from 'sonner'

/**
 * Export modal for list pages — date range, optional staff/status filters, Excel-friendly CSV.
 */
export function ExportModal({
  open,
  onClose,
  kind,
  loadAllRows,
  storeRows = [],
  clients = [],
  enquiries = [],
  quotations = [],
  users = [],
}) {
  const cfg = LIST_EXPORT_KINDS[kind]
  const [rangeMode, setRangeMode] = useState('preset')
  const [preset, setPreset] = useState('ytd')
  const [fromStr, setFromStr] = useState('')
  const [toStr, setToStr] = useState('')
  const [salesUserId, setSalesUserId] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const salesTeam = getSalesTeamUsers(users)

  if (!cfg) return null

  async function onConfirm() {
    setBusy(true)
    try {
      const count = await runListExport(kind, {
        rangeMode,
        preset,
        fromStr,
        toStr,
        salesUserId,
        status,
        loadAllRows,
        storeRows,
        clients,
        enquiries,
        quotations,
        users,
      })
      toast.success(`Exported ${count} row${count === 1 ? '' : 's'} to Excel (CSV)`)
      onClose()
    } catch (e) {
      toast.error(e?.message || 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  const rangePreview = resolveExportRange({ rangeMode, preset, fromStr, toStr })

  return (
    <Modal open={open} title={`Export ${cfg.title}`} onClose={onClose}>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        Choose filters, then download a spreadsheet with plain-language column headings and a link to open each record
        in the CRM.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Date range</label>
          <Select value={rangeMode} onChange={(e) => setRangeMode(e.target.value)}>
            <option value="preset">Preset period</option>
            <option value="custom">Custom dates</option>
          </Select>
        </div>
        {rangeMode === 'preset' ? (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Period</label>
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
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">From</label>
              <Input type="date" value={fromStr} onChange={(e) => setFromStr(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">To</label>
              <Input type="date" value={toStr} onChange={(e) => setToStr(e.target.value)} />
            </div>
          </>
        )}
        {cfg.statusOptions?.length > 1 ? (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">{cfg.statusLabel}</label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              {cfg.statusOptions.map((o) => (
                <option key={o.value || 'all'} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {cfg.showStaffFilter ? (
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Sales owner</label>
            <Select value={salesUserId} onChange={(e) => setSalesUserId(e.target.value)}>
              <option value="">All sales staff</option>
              {salesTeam.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        Export includes records created{' '}
        {rangePreview.from || rangePreview.to ? 'in the selected date range' : 'across all dates'}
        {status ? ` with status “${status}”` : ''}
        {salesUserId ? ` for the selected sales owner` : ''}.
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          data-testid="export-download"
          disabled={busy}
          onClick={() => void onConfirm()}
        >
          {busy ? 'Exporting…' : 'Download Excel file'}
        </Button>
      </div>
    </Modal>
  )
}

export function ListExportButton({ kind, ...modalProps }) {
  const [open, setOpen] = useState(false)
  const cfg = LIST_EXPORT_KINDS[kind]
  if (!cfg) return null
  return (
    <>
      <Button type="button" variant="outline" data-testid="list-export" onClick={() => setOpen(true)}>
        Export
      </Button>
      <ExportModal open={open} onClose={() => setOpen(false)} kind={kind} {...modalProps} />
    </>
  )
}
