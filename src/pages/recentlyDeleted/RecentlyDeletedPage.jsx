import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { toast } from 'sonner'
import { apiListRecentlyDeleted, apiRestoreDeleted } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { DataTable } from '../../components/tables/DataTable'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'

const columnHelper = createColumnHelper()

const TYPE = {
  client: { label: 'Client', path: (id) => `/clients/${id}` },
  enquiry: { label: 'Enquiry', path: (id) => `/enquiries/${id}` },
  quotation: { label: 'Quotation', path: (id) => `/quotations/${id}` },
  invoice: { label: 'Invoice', path: (id) => `/invoices/${id}` },
}

function ago(iso) {
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const mins = Math.round((Date.now() - t) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

/** Things deleted in the last 30 days, with a Restore button for each. */
export function RecentlyDeletedPage() {
  const role = useEffectiveRole()
  const manager = role === 'admin' || role === 'boss'
  const [items, setItems] = useState([])
  const [keepDays, setKeepDays] = useState(30)
  const [loading, setLoading] = useState(isApiMode())
  const [error, setError] = useState(null)
  const [restoring, setRestoring] = useState(null)
  const [restored, setRestored] = useState([])

  const load = useCallback(async () => {
    if (!isApiMode()) return
    setLoading(true)
    setError(null)
    try {
      const data = await apiListRecentlyDeleted()
      setItems(data?.items || [])
      if (data?.keepDays) setKeepDays(data.keepDays)
    } catch (e) {
      setError(e?.response?.data?.detail || e?.message || 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const restore = useCallback(async (row) => {
    setRestoring(row.id)
    try {
      await apiRestoreDeleted(row.id)
      setItems((list) => list.filter((r) => r.id !== row.id))
      setRestored((list) => [row, ...list])
      toast.success(`${TYPE[row.entityType]?.label || 'Record'} restored`)
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Could not restore')
    } finally {
      setRestoring(null)
    }
  }, [])

  const columns = useMemo(
    () => [
      columnHelper.accessor((r) => r.label || r.entityId, {
        id: 'what',
        header: 'What',
        cell: (info) => <span className="font-medium">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => TYPE[r.entityType]?.label || r.entityType, {
        id: 'type',
        header: 'Type',
        cell: (info) => <Badge tone="neutral">{info.getValue()}</Badge>,
      }),
      columnHelper.accessor((r) => r.deletedByName || '—', { id: 'by', header: 'Deleted by' }),
      columnHelper.accessor((r) => r.deletedAt, {
        id: 'when',
        header: 'When',
        cell: (info) => (
          <span className="whitespace-nowrap text-xs" title={new Date(info.getValue()).toLocaleString()}>
            {ago(info.getValue())}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: (info) => {
          const row = info.row.original
          return (
            <Button
              type="button"
              variant="secondary"
              disabled={restoring === row.id}
              onClick={() => void restore(row)}
              aria-label={`Restore ${row.label || row.entityId}`}
            >
              {restoring === row.id ? 'Restoring…' : 'Restore'}
            </Button>
          )
        },
      }),
    ],
    [restore, restoring],
  )

  return (
    <div className="app-page space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--lcm-text)]">Recently deleted</h1>
        <p className="mt-1 text-sm text-[var(--lcm-text-muted)]">
          Clients, enquiries, quotations and invoices deleted in the last {keepDays} days.{' '}
          {manager ? 'You see what everyone deleted.' : 'You see what you deleted.'} Restoring brings back the
          record with its lines and links.
        </p>
      </div>

      {restored.length ? (
        <Card title="Restored just now">
          <ul className="space-y-1 text-sm">
            {restored.map((r) => (
              <li key={r.id}>
                <Link className="font-semibold underline" to={TYPE[r.entityType]?.path(r.entityId) || '/dashboard'}>
                  {r.label || r.entityId}
                </Link>{' '}
                <span className="text-[var(--lcm-text-muted)]">({TYPE[r.entityType]?.label || r.entityType})</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        {!isApiMode() ? (
          <p className="text-sm text-[var(--lcm-text-muted)]">Not available in the offline demo.</p>
        ) : loading ? (
          <p className="text-sm text-[var(--lcm-text-muted)]">Loading…</p>
        ) : error ? (
          <div className="space-y-2">
            <p className="text-sm text-[var(--lcm-danger)]">{String(error)}</p>
            <Button type="button" variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-[var(--lcm-text-muted)]">
            Nothing deleted in the last {keepDays} days. When you delete something, it waits here so you can bring
            it back.
          </p>
        ) : (
          <DataTable columns={columns} data={items} pageSize={20} />
        )}
      </Card>
    </div>
  )
}
