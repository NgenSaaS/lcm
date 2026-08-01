import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createColumnHelper } from '@tanstack/react-table'
import { isApiMode } from '../../services/apiMode'
import { apiPortalInvoices } from '../../services/crmApi'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { PortalApiRequired } from './PortalApiRequired'
import { PortalPageHeader } from './PortalPageHeader'
import { useI18n } from '../../i18n/I18nProvider'

const columnHelper = createColumnHelper()

function payTone(s) {
  if (s === 'Paid') return 'green'
  if (s === 'Overdue') return 'red'
  return 'yellow'
}

export function PortalInvoicesList() {
  const navigate = useNavigate()
  const { t } = useI18n()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        const data = await apiPortalInvoices()
        setRows(Array.isArray(data) ? data : [])
      } catch (e) {
        toast.error(e?.message || 'Could not load invoices')
        setRows([])
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const columns = useMemo(
    () => [
      columnHelper.accessor('invoiceId', { header: 'Invoice ID' }),
      columnHelper.accessor('paymentStatus', {
        header: 'Payment',
        cell: (info) => <Badge tone={payTone(info.getValue())}>{info.getValue() || '—'}</Badge>,
      }),
      columnHelper.accessor('totalAmount', {
        header: 'Total',
        cell: (info) => {
          const r = info.row.original
          const n = Number(info.getValue())
          if (!Number.isFinite(n)) return '—'
          try {
            return new Intl.NumberFormat(undefined, {
              style: 'currency',
              currency: r.currency || 'USD',
            }).format(n)
          } catch {
            return String(n)
          }
        },
      }),
      columnHelper.accessor('dueDate', { header: 'Due' }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton
              action="edit"
              title="View invoice"
              onClick={() => navigate(`/portal/invoices/${encodeURIComponent(row.original.id)}`)}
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

  if (!isApiMode()) return <PortalApiRequired title="Invoices" />
  if (loading) return <Skeleton className="h-64" />

  return (
    <div className="space-y-4">
      <PortalPageHeader title={t('portal.invoices.title')} subtitle={t('portal.invoices.subtitle')} />
      <Card title={t('portal.nav.invoices')} accent="from-amber-500 to-slate-800">
        <DataTable columns={columns} data={rows} pageSize={10} />
      </Card>
    </div>
  )
}
