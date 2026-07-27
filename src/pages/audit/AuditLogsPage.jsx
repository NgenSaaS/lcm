import { useCallback, useEffect, useMemo, useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { apiListAuditEvents } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { DataTable } from '../../components/tables/DataTable'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'

const columnHelper = createColumnHelper()
const PAGE_SIZE = 20

export function AuditLogsPage() {
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (nextOffset) => {
    if (!isApiMode()) {
      setItems([])
      setTotal(0)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const data = await apiListAuditEvents({ limit: PAGE_SIZE, offset: nextOffset })
      setItems(Array.isArray(data?.items) ? data.items : [])
      setTotal(typeof data?.total === 'number' ? data.total : data?.items?.length || 0)
      setOffset(nextOffset)
      setError('')
    } catch (e) {
      const d = e?.response?.data?.detail
      setError(typeof d === 'string' ? d : e?.message || 'Could not load audit events')
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(0)
  }, [load])

  const columns = useMemo(
    () => [
      columnHelper.accessor((r) => r.createdAt, {
        id: 'when',
        header: 'When',
        cell: (info) => {
          const v = info.getValue()
          return (
            <span className="whitespace-nowrap text-xs text-slate-500">
              {v ? new Date(v).toLocaleString() : '—'}
            </span>
          )
        },
      }),
      columnHelper.accessor((r) => r.action, {
        id: 'action',
        header: 'Action',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => r.actorUserId || '—', {
        id: 'actor',
        header: 'Actor',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
      columnHelper.accessor(
        (r) => [r.resourceType, r.resourceId].filter(Boolean).join(' ') || '—',
        {
          id: 'resource',
          header: 'Resource',
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        },
      ),
      columnHelper.accessor((r) => r.ip || '—', {
        id: 'ip',
        header: 'IP',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
    ],
    [],
  )

  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + items.length, total)
  const canPrev = offset > 0
  const canNext = offset + items.length < total

  if (!isApiMode()) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Audit logs</h1>
        <p className="text-sm text-slate-500">Audit logs require API mode.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Audit logs</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Security-sensitive actions in this workspace (paginated).
        </p>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <Card title="Events" subtitle={`${total} total`} accent="from-slate-600 to-slate-900">
        {loading && items.length === 0 ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              data={items}
              pageSize={PAGE_SIZE}
              toolbar={
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>
                    Showing {pageStart}–{pageEnd} of {total}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!canPrev || loading}
                    onClick={() => void load(Math.max(0, offset - PAGE_SIZE))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!canNext || loading}
                    onClick={() => void load(offset + PAGE_SIZE)}
                  >
                    Next
                  </Button>
                </div>
              }
            />
          </>
        )}
      </Card>
    </div>
  )
}
