import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { downloadInvoiceDocument, downloadPortalInvoiceDocument } from '../../services/crmApi'

const VARIANTS = [
  { value: '', label: 'Auto (from linked enquiry)' },
  { value: 'air_export', label: 'Air export' },
  { value: 'sea_export', label: 'Sea export' },
  { value: 'road_export', label: 'Road export' },
  { value: 'multimodal_export', label: 'Multimodal export' },
  { value: 'air_import', label: 'Air import' },
  { value: 'sea_import', label: 'Sea import' },
  { value: 'road_import', label: 'Road import' },
  { value: 'multimodal_import', label: 'Multimodal import' },
]

export function InvoiceDocumentDownloads({ invoiceId, portal = false }) {
  const [busy, setBusy] = useState(false)
  const [variant, setVariant] = useState('')

  const disabled = useMemo(() => !invoiceId || !isApiMode(), [invoiceId])

  async function run(kind, format) {
    if (!invoiceId || !isApiMode()) return
    setBusy(true)
    try {
      const dl = portal ? downloadPortalInvoiceDocument : downloadInvoiceDocument
      await dl(invoiceId, kind, format, variant || undefined)
    } catch (e) {
      toast.error(typeof e?.message === 'string' ? e.message : 'Download failed')
    } finally {
      setBusy(false)
    }
  }

  if (!isApiMode()) return null

  return (
    <div className="rounded-none border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-900/40">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">Printed documents</h3>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        Freight tax invoice (template by mode) and transport docs (BL / AWB / CMR), using company branding from
        Settings. Multimodal enquiries use combined commercial checklists — not a multi-leg TMS.
      </p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="min-w-[200px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400" htmlFor="inv-doc-variant">
            Invoice template variant
          </label>
          <Select
            id="inv-doc-variant"
            value={variant}
            disabled={busy}
            onChange={(e) => setVariant(e.target.value)}
          >
            {VARIANTS.map((o) => (
              <option key={o.value || 'auto'} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void run('invoice', 'pdf')}>
            Invoice PDF
          </Button>
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void run('invoice', 'doc')}>
            Invoice Word
          </Button>
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void run('bl', 'pdf')}>
            BL / MTD PDF
          </Button>
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void run('awb', 'pdf')}>
            AWB PDF
          </Button>
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void run('cmr', 'pdf')}>
            CMR PDF
          </Button>
        </div>
      </div>
    </div>
  )
}
