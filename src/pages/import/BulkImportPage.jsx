import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { isApiMode } from '../../services/apiMode'
import {
  IMPORT_ENTITY_TYPES,
  apiDownloadImportTemplate,
  apiUploadImportFile,
  triggerTemplateDownload,
} from '../../services/bulkImportApi'

export function BulkImportPage() {
  const navigate = useNavigate()
  const [entityType, setEntityType] = useState('clients')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)

  async function downloadTemplate() {
    if (!isApiMode()) {
      toast.error('Bulk import requires API mode')
      return
    }
    try {
      const blob = await apiDownloadImportTemplate(entityType)
      triggerTemplateDownload(blob, `bulk_import_${entityType}_template.xlsx`)
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Download failed')
    }
  }

  async function handleUpload(e) {
    e.preventDefault()
    if (!file) {
      toast.error('Choose an Excel file')
      return
    }
    if (!isApiMode()) {
      toast.error('Bulk import requires API mode')
      return
    }
    setBusy(true)
    try {
      const job = await apiUploadImportFile(entityType, file)
      if (job.status === 'completed') {
        toast.success(`Import finished: ${job.successCount} succeeded, ${job.rejectedCount} rejected`)
      } else {
        toast.success(`Import queued (${job.totalRows} rows) — track progress on Import jobs`)
        navigate('/import/jobs')
      }
      setFile(null)
    } catch (err) {
      toast.error(err?.response?.data?.detail || err?.message || 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Bulk import</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload Excel files to create or update CRM records in bulk.
          </p>
        </div>
        <Button to="/import/jobs" variant="outline">
          View import jobs
        </Button>
      </div>

      <Card title="Entity type" subtitle="Choose what you are importing">
        <div className="flex flex-wrap gap-2">
          {IMPORT_ENTITY_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setEntityType(t.id)}
              className={`rounded-none border px-4 py-2 text-sm font-medium transition-colors ${
                entityType === t.id
                  ? 'border-[var(--color-va-blue)] bg-[var(--color-va-blue)] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Template" subtitle="Download the Excel template with field definitions">
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
          Fill the <strong>Data</strong> sheet. See the <strong>Field definitions</strong> sheet for required
          columns and types. Files within the sync row limit process immediately; larger files run in the
          background worker.
        </p>
        <Button type="button" variant="outline" onClick={() => void downloadTemplate()}>
          Download template
        </Button>
      </Card>

      <Card title="Upload" subtitle="Submit a completed .xlsx file">
        <form onSubmit={(ev) => void handleUpload(ev)} className="space-y-4">
          <input
            type="file"
            aria-label="Choose the completed Excel file"
            accept=".xlsx,.xlsm"
            className="block w-full text-sm text-slate-600 file:mr-4 file:rounded-none file:border-0 file:bg-[var(--color-va-blue)] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
            onChange={(ev) => setFile(ev.target.files?.[0] || null)}
          />
          <Button type="submit" variant="primary" disabled={busy || !file}>
            {busy ? 'Uploading…' : 'Upload and import'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
