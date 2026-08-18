import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { EnquiryForm } from '../enquiries/EnquiryForm'
import { cloneForm, emptyEnquiry, formFromExtracted } from '../enquiries/enquiryShared'
import { enquiryToApiWrite } from '../../services/enquiryApiWrite'
import {
  apiCommitDocExtractFile,
  apiDiscardDocExtractFile,
  apiDocExtractFileBlob,
  apiGetDocExtractJob,
} from '../../services/docExtractApi'
import { isApiMode } from '../../services/apiMode'

function isImage(ct, name) {
  const n = String(name || '').toLowerCase()
  const c = String(ct || '').toLowerCase()
  return c.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(n)
}

export function IngestReviewPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const [job, setJob] = useState(null)
  const [fileId, setFileId] = useState(null)
  const [form, setForm] = useState(() => cloneForm(emptyEnquiry()))
  const [previewUrl, setPreviewUrl] = useState(null)
  const [busy, setBusy] = useState(false)

  const files = job?.files || []
  const active = files.find((f) => f.id === fileId) || files[0]

  const load = useCallback(async () => {
    if (!isApiMode() || !jobId) return
    const data = await apiGetDocExtractJob(jobId)
    setJob(data)
    setFileId((prev) => {
      if (prev && (data.files || []).some((f) => f.id === prev)) return prev
      return data.files?.[0]?.id || null
    })
  }, [jobId])

  useEffect(() => {
    void load().catch((e) => toast.error(e?.response?.data?.detail || 'Could not load job'))
  }, [load])

  useEffect(() => {
    const st = job?.status
    if (st === 'queued' || st === 'processing') {
      const t = setInterval(() => {
        void load().catch(() => {})
      }, 2000)
      return () => clearInterval(t)
    }
    return undefined
  }, [job?.status, load])

  useEffect(() => {
    if (!active?.fields) {
      setForm(cloneForm(emptyEnquiry()))
      return
    }
    setForm(formFromExtracted(active.fields))
  }, [active?.id, active?.fields])

  useEffect(() => {
    let url
    let cancelled = false
    async function run() {
      if (!jobId || !active?.id) return
      try {
        const blob = await apiDocExtractFileBlob(jobId, active.id)
        if (cancelled) return
        url = URL.createObjectURL(blob)
        setPreviewUrl(url)
      } catch {
        setPreviewUrl(null)
      }
    }
    void run()
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [jobId, active?.id])

  const processing = job?.status === 'queued' || job?.status === 'processing'
  const imagePreview = active && isImage(active.contentType, active.filename)

  const confidenceByField = useMemo(() => active?.confidenceByField || {}, [active?.confidenceByField])

  async function handleCommit(payload) {
    if (!active) return
    setBusy(true)
    try {
      const res = await apiCommitDocExtractFile(jobId, active.id, enquiryToApiWrite(payload))
      toast.success('Enquiry created')
      const eid = res?.enquiryId
      if (eid) navigate(`/enquiries/${encodeURIComponent(eid)}`, { replace: true })
      else await load()
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Commit failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleDiscard() {
    if (!active) return
    setBusy(true)
    try {
      await apiDiscardDocExtractFile(jobId, active.id)
      toast.success('File discarded')
      const remaining = files.filter((f) => f.id !== active.id && f.status !== 'discarded')
      if (remaining.length === 0) navigate('/ingest', { replace: true })
      else {
        setFileId(remaining[0].id)
        await load()
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Discard failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Verify extract</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Job <span className="font-mono text-xs">{jobId}</span>
            {job ? ` · ${job.status} · ${job.progressPercent || 0}%` : ''}
          </p>
        </div>
        <Button to="/ingest" variant="outline">
          All batches
        </Button>
      </div>

      {files.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <button
              key={f.id}
              type="button"
              data-testid="ingest-file-tab"
              onClick={() => setFileId(f.id)}
              className="border px-3 py-1 text-xs"
              style={{
                borderColor: f.id === active?.id ? 'var(--lcm-primary)' : 'var(--lcm-border)',
                background: f.id === active?.id ? 'var(--lcm-primary-soft, transparent)' : 'transparent',
              }}
            >
              {f.filename} · {f.status}
            </button>
          ))}
        </div>
      ) : null}

      {processing ? (
        <Card title="Extracting">
          <p className="text-sm text-slate-600">
            Background worker is reading documents. This page refreshes automatically.
          </p>
        </Card>
      ) : null}

      {active?.error ? (
        <div data-testid="ingest-extract-error">
        <Card title="Extract error">
          <p className="text-sm text-[var(--lcm-danger)]">{active.error}</p>
        </Card>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Document" subtitle={active?.filename || 'Preview'}>
          {previewUrl && imagePreview ? (
            <div className="overflow-auto" style={{ maxHeight: '70vh' }}>
              <img src={previewUrl} alt={active?.filename || 'Document'} className="max-w-full" />
            </div>
          ) : previewUrl ? (
            <iframe
              title="Document preview"
              src={previewUrl}
              className="w-full border-0"
              style={{ minHeight: '70vh' }}
            />
          ) : (
            <p className="text-sm text-slate-500">No preview available.</p>
          )}
        </Card>

        <div>
          {active && active.status === 'committed' ? (
            <Card title="Committed">
              <p className="text-sm">
                Enquiry{' '}
                <Button to={`/enquiries/${encodeURIComponent(active.enquiryId)}`} variant="outline">
                  {active.enquiryId}
                </Button>
              </p>
            </Card>
          ) : (
            <>
              <EnquiryForm
                key={active?.id || 'empty'}
                defaultValues={form}
                form={form}
                setForm={setForm}
                onControlledReset={() => setForm(formFromExtracted(active?.fields || {}))}
                showPageHeader={false}
                isCreate
                confidenceByField={confidenceByField}
                onSubmitRecord={handleCommit}
                submitLabel={busy ? 'Saving…' : 'Commit enquiry'}
                submitTestId="ingest-commit"
                listPath="/ingest"
                title="Mapped enquiry"
                subtitle="Amber fields scored below 85% confidence — check them before commit."
              />
              <div className="mt-3">
                <Button type="button" variant="ghost" data-testid="ingest-discard" onClick={() => void handleDiscard()} disabled={busy || !active}>
                  Discard file
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
