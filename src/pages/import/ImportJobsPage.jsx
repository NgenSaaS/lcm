import { useCallback, useEffect, useMemo, useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { toast } from 'sonner'
import { DataTable } from '../../components/tables/DataTable'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Skeleton } from '../../components/ui/Skeleton'
import { isApiMode } from '../../services/apiMode'
import {
  apiCancelImportJob,
  apiDownloadImportRejections,
  apiListImportJobs,
  triggerTemplateDownload,
} from '../../services/bulkImportApi'

const columnHelper = createColumnHelper()

function statusTone(status) {
  if (status === 'completed') return 'green'
  if (status === 'failed') return 'red'
  if (status === 'cancelled') return 'yellow'
  if (status === 'running') return 'blue'
  return 'yellow'
}

function ProgressBar({ percent }) {
  const p = Math.min(100, Math.max(0, percent || 0))
  return (
    <div className="h-2 w-full min-w-[80px] bg-slate-200 dark:bg-slate-700">
      <div
        className="h-full bg-[var(--color-va-blue)] transition-all duration-300"
        style={{ width: `${p}%` }}
      />
    </div>
  )
}

export function ImportJobsPage() {
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(isApiMode())

  const load = useCallback(async () => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    try {
      const page = await apiListImportJobs({ limit: 100, offset: 0 })
      setJobs(page.items || [])
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Could not load jobs')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'running')

  useEffect(() => {
    if (!hasActive || !isApiMode()) return undefined
    const id = setInterval(() => void load(), 3000)
    return () => clearInterval(id)
  }, [hasActive, load])

  const downloadRejections = useCallback(async (jobId) => {
    try {
      const blob = await apiDownloadImportRejections(jobId)
      triggerTemplateDownload(blob, `import_rejections_${jobId}.xlsx`)
      toast.success('Rejection report downloaded')
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Download failed')
    }
  }, [])

  const cancelJob = useCallback(
    async (jobId) => {
      try {
        await apiCancelImportJob(jobId)
        toast.success('Import cancelled')
        await load()
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Cancel failed')
      }
    },
    [load],
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor('createdAt', {
        header: 'Created',
        cell: (info) => {
          const v = info.getValue()
          return v ? new Date(v).toLocaleString() : '—'
        },
      }),
      columnHelper.accessor('entityType', {
        header: 'Entity',
        cell: (info) => <span className="capitalize">{info.getValue()}</span>,
      }),
      columnHelper.accessor('fileName', { header: 'File' }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => (
          <Badge tone={statusTone(info.getValue())}>{info.getValue()}</Badge>
        ),
      }),
      columnHelper.display({
        id: 'progress',
        header: 'Progress',
        cell: ({ row }) => {
          const j = row.original
          if (j.status === 'queued') return <span className="text-xs text-slate-500">Waiting…</span>
          if (j.status === 'failed') return <span className="text-xs text-red-600">{j.errorMessage || 'Failed'}</span>
          return (
            <div className="space-y-1">
              <ProgressBar percent={j.progressPercent} />
              <span className="text-xs text-slate-500">
                {j.processedRows}/{j.totalRows}
              </span>
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'counts',
        header: 'Results',
        cell: ({ row }) => {
          const j = row.original
          if (j.status === 'queued' || j.status === 'running') return '—'
          return (
            <span className="text-sm">
              <span className="text-green-700 dark:text-green-400">{j.successCount} ok</span>
              {' / '}
              <span className="text-red-700 dark:text-red-400">{j.rejectedCount} rejected</span>
            </span>
          )
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const j = row.original
          const canCancel = j.status === 'queued' || j.status === 'running'
          const canDownload = j.hasRejections || j.rejectedCount > 0
          if (!canCancel && !canDownload) return null
          return (
            <div className="flex flex-wrap gap-2">
              {canCancel ? (
                <Button
                  type="button"
                  variant="outline"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={() => void cancelJob(j.id)}
                >
                  Cancel
                </Button>
              ) : null}
              {canDownload ? (
                <Button
                  type="button"
                  variant="outline"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={() => void downloadRejections(j.id)}
                >
                  Download rejections
                </Button>
              ) : null}
            </div>
          )
        },
      }),
    ],
    [cancelJob, downloadRejections],
  )

  if (loading) {
    return <Skeleton className="h-64 w-full" />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Import jobs</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Track bulk upload progress and download rejection reports.
          </p>
        </div>
        <Button to="/import/upload" variant="primary">
          New upload
        </Button>
      </div>

      <Card>
        <DataTable columns={columns} data={jobs} pageSize={20} />
      </Card>
    </div>
  )
}
