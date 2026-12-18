import { useCallback, useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { apiCreateCustomsJob, apiListCustomsJobs } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { DataTable } from '../../components/tables/DataTable'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { toast } from 'sonner'

const columnHelper = createColumnHelper()

function statusTone(status) {
  if (status === 'cleared') return 'green'
  if (status === 'held' || status === 'cancelled') return 'red'
  if (status === 'handed_off' || status === 'filed' || status === 'assessed') return 'blue'
  return 'neutral'
}

export function CustomsJobsList() {
  const navigate = useNavigate()
  const fetchJobs = useCallback((opts) => apiListCustomsJobs(opts), [])
  const {
    items,
    total,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    reload,
    error,
  } = useCrmPaginatedList(fetchJobs, { enabled: isApiMode() })

  const columns = useMemo(
    () => [
      columnHelper.accessor((r) => r.id, {
        id: 'id',
        header: 'Job',
        cell: (info) => (
          <Link className="font-mono text-xs text-[var(--lcm-primary)] underline-offset-2 hover:underline" to={`/customs/${info.getValue()}`}>
            {info.getValue()}
          </Link>
        ),
      }),
      columnHelper.accessor((r) => r.direction || '—', {
        id: 'direction',
        header: 'Direction',
        cell: (info) => <span className="capitalize">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => r.status || '—', {
        id: 'status',
        header: 'Status',
        cell: (info) => (
          <Badge tone={statusTone(info.getValue())}>{String(info.getValue()).replace(/_/g, ' ')}</Badge>
        ),
      }),
      columnHelper.accessor((r) => r.billOfEntryNo || r.shippingBillNo || '—', {
        id: 'refs',
        header: 'BE / SB',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => r.icegateRef || '—', {
        id: 'icegate',
        header: 'ICEGATE ref',
        cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
      }),
      columnHelper.accessor((r) => r.createdAt, {
        id: 'created',
        header: 'Created',
        cell: (info) => {
          const v = info.getValue()
          return (
            <span className="whitespace-nowrap text-xs text-slate-500">
              {v ? new Date(v).toLocaleString() : '—'}
            </span>
          )
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton label="View job" onClick={() => navigate(`/customs/${row.original.id}`)}>
              {icons.eye}
            </IconButton>
          </div>
        ),
      }),
    ],
    [navigate],
  )

  if (!isApiMode()) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Customs jobs</h1>
        <p className="text-sm text-slate-500">Customs jobs are not available in the offline demo.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Customs jobs</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Partner-led ICEGATE / CHA handoff — filing stays with your customs partner.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button to="/customs/settings" variant="outline">
            Partner settings
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              void (async () => {
                try {
                  const job = await apiCreateCustomsJob({ direction: 'import' })
                  toast.success('Customs job created')
                  navigate(`/customs/${job.id}`)
                } catch (e) {
                  toast.error(e?.response?.data?.detail || 'Could not create job')
                }
              })()
            }}
          >
            New job
          </Button>
        </div>
      </div>

      <Card
        title="Jobs"
        subtitle={total > items.length || hasMore ? `Showing ${items.length} of ${total}` : total ? `${total} total` : undefined}
        accent="from-slate-700 to-blue-900"
      >
        <ListPageBody loading={loading} error={error} onRetry={reload} loadingSubtitle="Loading customs jobs…">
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
