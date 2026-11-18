import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { isApiMode } from '../../services/apiMode'
import { apiDocExtractUploadFiles, apiListDocExtractJobs } from '../../services/docExtractApi'

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.zip'

export function IngestPage() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [files, setFiles] = useState([])
  const [jobs, setJobs] = useState([])

  async function loadJobs() {
    if (!isApiMode()) return
    try {
      const data = await apiListDocExtractJobs()
      setJobs(Array.isArray(data?.items) ? data.items : [])
    } catch {
      setJobs([])
    }
  }

  useEffect(() => {
    void loadJobs()
  }, [])

  const addFiles = useCallback((list) => {
    const next = [...list].filter(Boolean)
    if (!next.length) return
    setFiles((prev) => {
      const names = new Set(prev.map((f) => `${f.name}:${f.size}`))
      const extra = next.filter((f) => !names.has(`${f.name}:${f.size}`))
      return [...prev, ...extra]
    })
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    if (!files.length) {
      toast.error('Drop or choose at least one file')
      return
    }
    if (!isApiMode()) {
      toast.error('Uploading documents is not available in the offline demo')
      return
    }
    setBusy(true)
    try {
      const job = await apiDocExtractUploadFiles(files)
      const id = job.jobId || job.id
      toast.success(
        job.status === 'queued' || job.httpStatus === 202
          ? 'Batch queued — extraction continues in the background'
          : 'Extraction finished — review fields before saving',
      )
      setFiles([])
      if (id) navigate(`/ingest/${encodeURIComponent(id)}`)
      else await loadJobs()
    } catch (err) {
      toast.error(err?.response?.data?.detail || err?.message || 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Upload documents</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Drop invoices, quotes, packing lists, or bills of lading. AI pre-fills an enquiry; you verify
          before anything is saved.
        </p>
      </div>

      <Card title="Upload files" subtitle="PDF, PNG, JPEG, WebP, or a ZIP of those files (max 25 MB compressed)">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div
            data-testid="ingest-dropzone"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') e.currentTarget.querySelector('input[type=file]')?.click()
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              addFiles(e.dataTransfer.files)
            }}
            className="border border-dashed p-8 text-center"
            style={{
              borderColor: dragOver ? 'var(--lcm-primary)' : 'var(--lcm-border)',
              background: dragOver ? 'var(--lcm-primary-soft, transparent)' : 'var(--lcm-surface)',
            }}
          >
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
              Drag and drop files here
            </p>
            <p className="mt-1 text-xs text-slate-500">or choose from your computer. Up to 3 files are read straight away; a ZIP or more files are read in the background.</p>
            <input
              data-testid="ingest-file-input"
              aria-label="Choose files to upload"
              className="mt-4 block w-full text-sm"
              type="file"
              multiple
              accept={ACCEPT}
              onChange={(e) => addFiles(e.target.files || [])}
            />
          </div>

          {files.length ? (
            <ul data-testid="ingest-file-list" className="space-y-1 text-sm">
              {files.map((f) => (
                <li key={`${f.name}:${f.size}`} className="flex justify-between gap-2 border-t border-slate-100 pt-1 dark:border-slate-800">
                  <span className="truncate">{f.name}</span>
                  <span className="shrink-0 text-slate-500">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" data-testid="ingest-extract" disabled={busy || !files.length}>
              {busy ? 'Processing…' : 'Extract'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setFiles([])} disabled={busy || !files.length}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Recent batches" subtitle="Job id, status, and progress">
        {jobs.length === 0 ? (
          <p className="text-sm text-slate-500">No uploads yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-mono text-xs">{j.id}</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    {j.filename || 'batch'} · {j.status} · {j.fileCount || 0} file(s) · {j.progressPercent || 0}%
                  </p>
                </div>
                <Button to={`/ingest/${encodeURIComponent(j.id)}`} variant="outline">
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
