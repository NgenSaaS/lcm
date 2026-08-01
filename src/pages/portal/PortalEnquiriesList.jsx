import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createColumnHelper } from '@tanstack/react-table'
import { isApiMode } from '../../services/apiMode'
import { apiPortalEnquiries } from '../../services/crmApi'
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

export function PortalEnquiriesList() {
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
        const data = await apiPortalEnquiries()
        setRows(Array.isArray(data) ? data : [])
      } catch (e) {
        toast.error(e?.message || 'Could not load enquiries')
        setRows([])
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const columns = useMemo(
    () => [
      columnHelper.accessor('enquiryId', { header: 'Enquiry ID' }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => <Badge tone="blue">{info.getValue() || '—'}</Badge>,
      }),
      columnHelper.accessor('serviceType', { header: 'Service' }),
      columnHelper.accessor((r) => [r.originCity, r.originCountry].filter(Boolean).join(', '), {
        id: 'origin',
        header: 'Origin',
      }),
      columnHelper.accessor((r) => [r.destCity, r.destCountry].filter(Boolean).join(', '), {
        id: 'dest',
        header: 'Destination',
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton
              action="edit"
              title="View enquiry"
              onClick={() => navigate(`/portal/enquiries/${encodeURIComponent(row.original.id)}`)}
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

  if (!isApiMode()) return <PortalApiRequired title="Enquiries" />
  if (loading) return <Skeleton className="h-64" />

  return (
    <div className="space-y-4">
      <PortalPageHeader title={t('portal.enquiries.title')} subtitle={t('portal.enquiries.subtitle')} />
      <Card title={t('portal.nav.enquiries')} accent="from-[var(--lcm-primary,#2563eb)] to-slate-800">
        <DataTable columns={columns} data={rows} pageSize={10} />
      </Card>
    </div>
  )
}
