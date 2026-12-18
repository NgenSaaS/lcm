import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  apiGetCustomsJob,
  apiHandoffCustomsJob,
  apiPatchCustomsJob,
} from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Badge } from '../../components/ui/Badge'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'

function statusTone(status) {
  if (status === 'cleared') return 'green'
  if (status === 'held' || status === 'cancelled') return 'red'
  if (status === 'handed_off' || status === 'filed' || status === 'assessed') return 'blue'
  return 'neutral'
}

export function CustomsJobDetail() {
  const { id } = useParams()
  const [job, setJob] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    billOfEntryNo: '',
    shippingBillNo: '',
    icegateRef: '',
    chaName: '',
    iecCode: '',
    notes: '',
  })

  const reload = useCallback(async () => {
    if (!isApiMode() || !id) return
    setLoading(true)
    try {
      const data = await apiGetCustomsJob(id)
      setJob(data)
      setForm({
        billOfEntryNo: data.billOfEntryNo || '',
        shippingBillNo: data.shippingBillNo || '',
        icegateRef: data.icegateRef || '',
        chaName: data.chaName || '',
        iecCode: data.iecCode || '',
        notes: data.notes || '',
      })
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not load job')
      setJob(null)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!isApiMode()) {
    return <p className="text-sm text-slate-500">Not available in the offline demo.</p>
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (!job) {
    return <p className="text-sm text-red-600">Customs job not found.</p>
  }

  const history = Array.isArray(job.statusHistory) ? job.statusHistory : []
  const checklist = Array.isArray(job.docChecklist) ? job.docChecklist : []

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs text-slate-500">
            <Link to="/customs" className="text-[var(--lcm-primary)] hover:underline">
              Customs jobs
            </Link>
          </p>
          <h1 className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white">{job.id}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(job.status)}>{String(job.status || '').replace(/_/g, ' ')}</Badge>
            <span className="text-xs capitalize text-slate-500">{job.direction}</span>
            <span className="text-xs text-slate-400">via {job.provider}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {job.portalUrl ? (
            <a
              href={job.portalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center border border-[var(--lcm-border-strong)] bg-[var(--lcm-surface)] px-3 py-2 text-sm font-medium text-[var(--lcm-text)] hover:bg-[var(--lcm-primary-soft)]"
            >
              Open partner portal
            </a>
          ) : null}
          {job.status === 'draft' ? (
            <Button
              type="button"
              variant="primary"
              disabled={saving}
              onClick={() => {
                void (async () => {
                  setSaving(true)
                  try {
                    const res = await apiHandoffCustomsJob(job.id)
                    setJob(res.job)
                    toast.success(res.handoff?.delivered ? 'Handed off to partner' : 'Marked handed off (manual)')
                  } catch (e) {
                    toast.error(e?.response?.data?.detail || 'Handoff failed')
                  } finally {
                    setSaving(false)
                  }
                })()
              }}
            >
              Hand off to partner
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Filing references" subtitle="Updated by your team, or automatically by your customs broker" accent="from-slate-600 to-slate-900">
          <div className="space-y-3 text-sm">
            {[
              ['billOfEntryNo', 'Bill of Entry no.'],
              ['shippingBillNo', 'Shipping Bill no.'],
              ['icegateRef', 'ICEGATE ref'],
              ['chaName', 'CHA name'],
              ['iecCode', 'IEC code'],
            ].map(([key, label]) => (
              <label key={key} className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-500">{label}</span>
                <Input
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </label>
            ))}
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">Notes</span>
              <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                void (async () => {
                  setSaving(true)
                  try {
                    const updated = await apiPatchCustomsJob(job.id, form)
                    setJob(updated)
                    toast.success('Saved')
                  } catch (e) {
                    toast.error(e?.response?.data?.detail || 'Save failed')
                  } finally {
                    setSaving(false)
                  }
                })()
              }}
            >
              Save references
            </Button>
          </div>
        </Card>

        <Card title="Links" subtitle="Enquiry / shipment context" accent="from-blue-700 to-slate-900">
          <ul className="space-y-2 text-sm">
            <li>
              Enquiry:{' '}
              {job.enquiryId ? (
                <Link className="text-[var(--lcm-primary)] hover:underline" to={`/enquiries/${job.enquiryId}`}>
                  {job.enquiryId}
                </Link>
              ) : (
                '—'
              )}
            </li>
            <li>
              Client:{' '}
              {job.clientId ? (
                <Link className="text-[var(--lcm-primary)] hover:underline" to={`/clients/${job.clientId}`}>
                  {job.clientId}
                </Link>
              ) : (
                '—'
              )}
            </li>
            <li>Shipment: {job.shipmentId || '—'}</li>
            <li>
              Handed off:{' '}
              {job.handedOffAt ? new Date(job.handedOffAt).toLocaleString() : '—'}
            </li>
          </ul>
          {job.payloadSnapshot ? (
            <pre className="mt-4 max-h-64 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-slate-700 dark:bg-slate-900">
              {JSON.stringify(job.payloadSnapshot, null, 2)}
            </pre>
          ) : null}
        </Card>
      </div>

      <Card title="Document checklist" accent="from-amber-500 to-slate-800">
        <ul className="space-y-2 text-sm">
          {checklist.map((d) => (
            <li key={d.code} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(d.attached)}
                onChange={(e) => {
                  const next = checklist.map((row) =>
                    row.code === d.code ? { ...row, attached: e.target.checked } : row,
                  )
                  void (async () => {
                    try {
                      const updated = await apiPatchCustomsJob(job.id, { docChecklist: next })
                      setJob(updated)
                    } catch (err) {
                      toast.error(err?.response?.data?.detail || 'Update failed')
                    }
                  })()
                }}
              />
              <span>{d.label || d.code}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Status timeline" accent="from-slate-500 to-slate-800">
        <ol className="space-y-2 text-sm">
          {history.length === 0 ? <li className="text-slate-500">No history yet.</li> : null}
          {[...history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`} className="flex flex-wrap gap-2 border-b border-slate-100 py-2 dark:border-slate-800">
              <Badge tone={statusTone(h.status)}>{String(h.status || '').replace(/_/g, ' ')}</Badge>
              <span className="text-xs text-slate-500">{h.at ? new Date(h.at).toLocaleString() : ''}</span>
              {h.note ? <span className="text-xs text-slate-600 dark:text-slate-300">{h.note}</span> : null}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  )
}
