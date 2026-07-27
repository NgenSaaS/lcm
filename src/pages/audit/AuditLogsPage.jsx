import { useCallback, useMemo } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { apiListAuditEvents } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { DataTable } from '../../components/tables/DataTable'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'

const columnHelper = createColumnHelper()

export function AuditLogsPage() {
  const fetchEvents = useCallback((opts) => apiListAuditEvents(opts), [])
  const {
    items,
    total,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    reload,
    error,
  } = useCrmPaginatedList(fetchEvents, { enabled: isApiMode() })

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
          Security-sensitive actions in this workspace.
        </p>
      </div>

      <Card
        title="Events"
        subtitle={
          total > items.length || hasMore
            ? `Showing ${items.length} of ${total}`
            : total
              ? `${total} total`
              : undefined
        }
        accent="from-slate-600 to-slate-900"
      >
        <ListPageBody loading={loading} error={error} onRetry={reload} loadingSubtitle="Loading audit events…">
          <DataTable columns={columns} data={items} pageSize={8} />
          {hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${items.length} / ${total})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>
    </div>
  )
}
