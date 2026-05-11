import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { useAppStore } from '../../store/useAppStore'

const columnHelper = createColumnHelper()

function statusTone(code) {
  if (code === 'delivered') return 'green'
  if (code === 'delayed') return 'red'
  if (code === 'in_transit') return 'blue'
  return 'yellow'
}

export function PortalShipmentsList() {
  const navigate = useNavigate()
  const logout = useAppStore((s) => s.logout)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        const data = await crmApi.apiPortalShipments()
        setRows(Array.isArray(data) ? data : [])
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not load shipments')
        setRows([])
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const columns = useMemo(
    () => [
      columnHelper.accessor('trackingPublicId', { header: 'Tracking ID' }),
      columnHelper.accessor('statusLabel', {
        header: 'Status',
        cell: (info) => {
          const row = info.row.original
          return (
            <Badge tone={statusTone(row.statusCode)}>{info.getValue() || row.statusCode}</Badge>
          )
        },
      }),
      columnHelper.accessor('locationLabel', {
        header: 'Location',
        cell: (info) => info.getValue() || '—',
      }),
      columnHelper.accessor('lastStatusAt', {
        header: 'Updated',
        cell: (info) => {
          const v = info.getValue()
          if (!v) return '—'
          try {
            return format(parseISO(String(v).replace(/\.\d{3}Z$/, 'Z')), 'PPpp')
          } catch {
            return String(v)
          }
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton
              action="edit"
              title="View shipment"
              onClick={() => navigate(`/portal/shipments/${encodeURIComponent(row.original.trackingPublicId)}`)}
            >
              {icons.eye}
            </IconButton>
          </div>
        ),
        enableSorting: false,
      }),
    ],
    [navigate],
  )

  if (!isApiMode()) {
    return (
      <Card title="Shipment tracking" accent="from-blue-600 to-slate-700">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Portal tracking requires API mode (<code className="font-mono text-xs">VITE_API_BASE_URL</code>).
        </p>
      </Card>
    )
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Your shipments</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Visible after an invoice exists for your account. Tracking IDs are assigned when the invoice is posted with a payment
          status.
        </p>
      </div>
      <Card title="Shipments" subtitle="Statuses and locations are maintained by operations" accent="from-emerald-500 to-slate-800">
        <DataTable columns={columns} data={rows} pageSize={8} />
      </Card>
      <p className="text-center text-xs text-slate-500">
        Wrong account?{' '}
        <button
          type="button"
          className="text-[var(--color-va-blue)] underline-offset-2 hover:underline"
          onClick={() => {
            logout()
            navigate('/login', { replace: true })
          }}
        >
          Sign out
        </button>
      </p>
    </div>
  )
}
