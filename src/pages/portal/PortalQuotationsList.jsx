import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createColumnHelper } from '@tanstack/react-table'
import { isApiMode } from '../../services/apiMode'
import { apiPortalQuotations } from '../../services/crmApi'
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

function quoteTone(s) {
  if (s === 'Accepted') return 'green'
  if (s === 'Rejected') return 'red'
  if (s === 'Sent') return 'blue'
  return 'neutral'
}

export function PortalQuotationsList() {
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
        const data = await apiPortalQuotations()
        setRows(Array.isArray(data) ? data : [])
      } catch (e) {
        toast.error(e?.message || 'Could not load quotations')
        setRows([])
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const columns = useMemo(
    () => [
      columnHelper.accessor('quoteId', { header: 'Quote ID' }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => <Badge tone={quoteTone(info.getValue())}>{info.getValue() || '—'}</Badge>,
      }),
      columnHelper.accessor('finalAmount', {
        header: 'Amount',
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
      columnHelper.accessor('enquiryId', { header: 'Enquiry' }),
      columnHelper.accessor('validUntil', { header: 'Valid until' }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton
              action="edit"
              title="View quotation"
              onClick={() => navigate(`/portal/quotations/${encodeURIComponent(row.original.id)}`)}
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

  if (!isApiMode()) return <PortalApiRequired title="Quotations" />
  if (loading) return <Skeleton className="h-64" />

  return (
    <div className="space-y-4">
      <PortalPageHeader title={t('portal.quotations.title')} subtitle={t('portal.quotations.subtitle')} />
      <Card title={t('portal.nav.quotations')} accent="from-[var(--lcm-primary,#2563eb)] to-slate-800">
        <DataTable columns={columns} data={rows} pageSize={10} />
      </Card>
    </div>
  )
}
