import { useCallback, useMemo, useRef, useState } from 'react'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'
import { useDetailOnView } from '../../hooks/useDetailOnView'
import { useNavigate } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { useAppStore } from '../../store/useAppStore'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { sourceLabel } from './enquiryShared'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { toastDeletedWithUndo } from '../../utils/undoDelete'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { useHydrated } from '../../hooks/useHydrated'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { Skeleton } from '../../components/ui/Skeleton'
import { EnquiryDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { toast } from 'sonner'
import { listClientLabel } from '../../utils/listClientLabel'
import { useLinkedClient } from '../../hooks/useLinkedClient'
import {
  canAssignPricingTeam,
  canDeleteEnquiry,
  canEditEnquiryCore,
  canEditEnquiryPricing,
  canUseSalesPipeline,
  canViewAllEnquiries,
  canSeeEnquiry,
} from '../../utils/permissions'

function statusTone(status) {
  if (status === 'New') return 'yellow'
  if (status === 'In Progress') return 'blue'
  if (status === 'Quoted') return 'violet'
  if (status === 'Closed') return 'green'
  return 'neutral'
}

const columnHelper = createColumnHelper()

export function EnquiriesList() {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const userId = useAppStore((s) => s.auth.user?.id)
  const clients = useAppStore((s) => s.clients)
  const users = useAppStore((s) => s.users)
  const storeEnquiries = useAppStore((s) => s.enquiries)
  const crmCounts = useAppStore((s) => s.crmCounts)
  const fetchEnquiries = useCallback((opts) => crmApi.apiListEnquiries(opts), [])
  const {
    items: apiEnquiries,
    loading: listLoading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadEnquiries,
    error: listError,
  } = useCrmPaginatedList(fetchEnquiries, { enabled: isApiMode() })
  const enquiries = isApiMode() ? apiEnquiries : storeEnquiries
  const pageLoading = isApiMode() ? listLoading : !hydrated
  const deleteEnquiry = useAppStore((s) => s.deleteEnquiry)
  const setEnquiryPricingAssignees = useAppStore((s) => s.setEnquiryPricingAssignees)

  const pricingTeamUsers = useMemo(() => users.filter((u) => u.role === 'pricing'), [users])

  const [viewRow, setViewRow] = useState(null)
  const { detail: viewDetail, loading: viewLoading } = useDetailOnView(
    viewRow,
    isApiMode() ? crmApi.apiFetchEnquiry : null,
  )
  const [deleteId, setDeleteId] = useState(null)
  const [assignRow, setAssignRow] = useState(null)
  const [assignSelected, setAssignSelected] = useState([])
  const printDetailRef = useRef(null)
  const linkedClient = useLinkedClient(viewDetail)

  const openAssign = useCallback((row) => {
    setAssignSelected([...(row.assignedPricingUserIds || [])])
    setAssignRow(row)
  }, [])

  const visibleEnquiries = useMemo(() => {
    if (!role || !userId) return []
    if (canViewAllEnquiries(role)) return enquiries
    return enquiries.filter((e) => canSeeEnquiry(role, e, userId))
  }, [enquiries, role, userId])

  const resolveClientName = useCallback(
    (cid) =>
      clients.find((c) => c.id === cid)?.companyName ||
      clients.find((c) => c.id === cid)?.clientName ||
      '—',
    [clients],
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor('enquiryId', {
        header: 'ID',
        cell: (info) => <span className="whitespace-nowrap text-xs tabular-nums">{info.getValue()}</span>,
      }),
      columnHelper.accessor((row) => listClientLabel(row, resolveClientName), { id: 'client', header: 'Client' }),
      columnHelper.accessor('serviceType', {
        header: 'Service',
        cell: (info) => <span className="capitalize">{info.getValue() || '—'}</span>,
      }),
      columnHelper.accessor('source', { header: 'Source', cell: (info) => sourceLabel(info.getValue()) }),
      columnHelper.accessor('priority', { header: 'Priority' }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => <Badge tone={statusTone(info.getValue())}>{info.getValue()}</Badge>,
        filterFn: 'equals',
        meta: {
          filter: 'select',
          filterLabel: 'Status',
          options: [
            { value: 'New', label: 'New' },
            { value: 'In Progress', label: 'In Progress' },
            { value: 'Quoted', label: 'Quoted' },
            { value: 'Closed', label: 'Closed' },
          ],
        },
      }),
      columnHelper.accessor('expectedValue', {
        header: 'Value',
        cell: (info) => `$${Number(info.getValue() || 0).toLocaleString()}`,
      }),
      columnHelper.accessor('followUpDate', {
        header: 'Follow-up',
        cell: (info) => {
          const v = info.getValue()
          if (!v) return '—'
          try {
            return format(parseISO(v), 'PP')
          } catch {
            return v
          }
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => {
          const e = row.original
          return (
            <div className={ROW_ACTIONS_CLASS}>
              <IconButton action="view" title="View details" onClick={() => setViewRow(e)}>
                {icons.eye}
              </IconButton>
              {canEditEnquiryPricing(role, e, userId) ? (
                <IconButton
                  action="pricing"
                  title="Add line pricing"
                  onClick={() => navigate(`/enquiries/${e.id}/pricing`)}
                >
                  {icons.tag}
                </IconButton>
              ) : null}
              {canAssignPricingTeam(role) ? (
                <IconButton action="assign" title="Assign pricing team" onClick={() => openAssign(e)}>
                  {icons.userPlus}
                </IconButton>
              ) : null}
              {canEditEnquiryCore(role) ? (
                <IconButton action="edit" title="Edit enquiry" onClick={() => navigate(`/enquiries/${e.id}/edit`)}>
                  {icons.pencil}
                </IconButton>
              ) : null}
              {canDeleteEnquiry(role) ? (
                <IconButton action="delete" title="Delete" onClick={() => setDeleteId(e.id)}>
                  {icons.trash}
                </IconButton>
              ) : null}
            </div>
          )
        },
        enableSorting: false,
      }),
    ],
    [navigate, openAssign, resolveClientName, role, userId],
  )

  // Page chrome always mounts — loading/error live inside the card so the
  // module never looks like an empty white pane under the banners.
  function toggleAssign(uid) {
    setAssignSelected((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]))
  }

  function saveAssignees() {
    if (!assignRow) return
    void (async () => {
      try {
        await setEnquiryPricingAssignees(assignRow.id, assignSelected)
        toast.success('Pricing team updated')
        setAssignRow(null)
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not save assignments')
      }
    })()
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Enquiries</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">
            {role === 'pricing' ? 'Only enquiries assigned to you are listed.' : 'Every enquiry and where it stands. Use Create enquiry to add one.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ListExportButton
            kind="enquiries"
            loadAllRows={() => fetchAllListRows(fetchEnquiries)}
            storeRows={storeEnquiries}
            clients={clients}
            users={users}
          />
          {role && canUseSalesPipeline(role) ? (
            <Button to="/enquiries/new" variant="primary">
              Create enquiry
            </Button>
          ) : null}
        </div>
      </div>

      <Card
        title="All enquiries"
        subtitle={
          crmCounts?.enquiries > visibleEnquiries.length
            ? `Showing ${visibleEnquiries.length} of ${crmCounts.enquiries} (newest loaded first)`
            : undefined
        }
        accent="from-green-500 to-yellow-400"
      >
        <ListPageBody
          loading={pageLoading}
          error={isApiMode() ? listError : null}
          onRetry={reloadEnquiries}
          loadingSubtitle="Loading enquiries…"
        >
          <DataTable columns={columns} data={visibleEnquiries} pageSize={8} />
          {isApiMode() && hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${visibleEnquiries.length} / ${crmCounts?.enquiries ?? '…'})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>

      <Modal open={!!viewRow} title="Enquiry details" onClose={() => setViewRow(null)} wide>
        {viewRow ? (
          viewLoading ? (
            <Skeleton className="h-64" />
          ) : (
            <>
              <EntityShareToolbar
                kind="enquiry"
                record={viewDetail}
                client={linkedClient.client}
                printRootRef={printDetailRef}
              />
              <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
                <h2 className="mb-3 hidden text-base font-bold text-slate-900 print:block dark:text-white">
                  Enquiry {viewDetail.enquiryId || viewDetail.id}
                </h2>
                <EnquiryDetailView enquiry={viewDetail} clientLabel={linkedClient.label} />
              </div>
            </>
          )
        ) : null}
      </Modal>

      <Modal open={!!assignRow} title="Assign pricing team" onClose={() => setAssignRow(null)} wide>
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
          Sets enquiry-wide pricing assignees (default for lines with no per-line assignees). To assign different users per line item, use Edit enquiry → Pricing line items.
        </p>
        {pricingTeamUsers.length === 0 ? (
          <p className="text-sm text-amber-700">Create users with the Pricing role under Users first.</p>
        ) : (
          <div className="mb-6 flex flex-col gap-3">
            {pricingTeamUsers.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={assignSelected.includes(u.id)} onChange={() => toggleAssign(u.id)} />
                <span>
                  {u.name} <span className="text-slate-500">({u.email})</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="primary" onClick={saveAssignees} disabled={!pricingTeamUsers.length}>
            Save assignments
          </Button>
          <Button type="button" variant="ghost" onClick={() => setAssignRow(null)}>
            Cancel
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        title="Delete enquiry?"
        message="The enquiry and its lines are removed from lists and reports. You can undo this for 30 days from Recently deleted."
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          void (async () => {
            try {
              const res = await deleteEnquiry(deleteId)
              toastDeletedWithUndo('enquiry', res, isApiMode() ? reloadEnquiries : undefined)
              // The server list does not drop the row by itself.
              if (isApiMode()) void reloadEnquiries()
            } catch (e) {
              const d = e?.response?.data?.detail
              toast.error(typeof d === 'string' ? d : e?.message || 'Delete failed')
            }
            setDeleteId(null)
          })()
        }}
      />
    </div>
  )
}
