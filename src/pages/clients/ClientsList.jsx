import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { useAppStore } from '../../store/useAppStore'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { toastDeletedWithUndo } from '../../utils/undoDelete'
import { Badge } from '../../components/ui/Badge'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { useHydrated } from '../../hooks/useHydrated'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { ClientDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { toast } from 'sonner'
import { canUseSalesPipeline } from '../../utils/permissions'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'

const columnHelper = createColumnHelper()

export function ClientsList() {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const storeClients = useAppStore((s) => s.clients)
  const crmCounts = useAppStore((s) => s.crmCounts)
  const deleteClient = useAppStore((s) => s.deleteClient)
  const fetchClients = useCallback((opts) => crmApi.apiListClients(opts), [])
  const {
    items: apiClients,
    total: clientsTotal,
    loading: listLoading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadClients,
    error: listError,
  } = useCrmPaginatedList(fetchClients, { enabled: isApiMode() })
  const clients = isApiMode() ? apiClients : storeClients
  const pageLoading = isApiMode() ? listLoading : !hydrated

  const [viewRow, setViewRow] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const printDetailRef = useRef(null)

  const columns = useMemo(
    () => [
      columnHelper.accessor('clientName', { header: 'Name' }),
      columnHelper.accessor('companyName', { header: 'Company' }),
      columnHelper.accessor(
        (row) => `${row.email} · ${row.phone}`,
        { id: 'contact', header: 'Contact' },
      ),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) =>
          info.getValue() === 'Active' ? (
            <Badge tone="green">Active</Badge>
          ) : (
            <Badge tone="neutral">Inactive</Badge>
          ),
        filterFn: 'equals',
        meta: {
          filter: 'select',
          filterLabel: 'Status',
          options: [
            { value: 'Active', label: 'Active' },
            { value: 'Inactive', label: 'Inactive' },
          ],
        },
      }),
      columnHelper.accessor('createdAt', {
        header: 'Created',
        cell: (info) => {
          const v = info.getValue()
          try {
            return v ? format(parseISO(v), 'PP') : '—'
          } catch {
            return v
          }
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton action="view" title="View details" onClick={() => setViewRow(row.original)}>
              {icons.eye}
            </IconButton>
            <IconButton action="edit" title="Edit client" onClick={() => navigate(`/clients/${row.original.id}/edit`)}>
              {icons.pencil}
            </IconButton>
            <IconButton action="delete" title="Delete client" onClick={() => setDeleteId(row.original.id)}>
              {icons.trash}
            </IconButton>
          </div>
        ),
        enableSorting: false,
      }),
    ],
    [navigate],
  )

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Clients</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">Everyone you do business with. Use Create client to add one.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <div className="flex flex-wrap gap-2">
            <ListExportButton kind="clients" loadAllRows={() => fetchAllListRows(fetchClients)} storeRows={storeClients} />
            <Button to="/clients/new" variant="primary">
              Create client
            </Button>
          </div>
        ) : (
          <ListExportButton kind="clients" loadAllRows={() => fetchAllListRows(fetchClients)} storeRows={storeClients} />
        )}
      </div>

      <Card
        title="Client directory"
        subtitle={
          isApiMode() && (crmCounts?.clients > clients.length || hasMore)
            ? `Showing ${clients.length} of ${crmCounts?.clients ?? clientsTotal} (newest first)`
            : 'Sort, search, filter, paginate'
        }
        accent="from-amber-400 to-red-600"
      >
        <ListPageBody
          loading={pageLoading}
          error={isApiMode() ? listError : null}
          onRetry={reloadClients}
          loadingSubtitle="Loading directory…"
        >
          <DataTable columns={columns} data={clients} pageSize={8} />
          {isApiMode() && hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${clients.length} / ${crmCounts?.clients ?? clientsTotal})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>

      <Modal open={!!viewRow} title="Client details" onClose={() => setViewRow(null)} wide>
        {viewRow ? (
          <>
            <EntityShareToolbar kind="client" record={viewRow} client={viewRow} printRootRef={printDetailRef} />
            <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
              <ClientDetailView client={viewRow} />
            </div>
          </>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        title="Delete client?"
        message="A client that still has enquiries, quotations or invoices cannot be deleted. You can undo this for 30 days from Recently deleted."
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          void (async () => {
            try {
              const res = await deleteClient(deleteId)
              if (!res.ok) toast.error(res.error)
              else {
                toastDeletedWithUndo('client', res, isApiMode() ? reloadClients : undefined)
                if (isApiMode()) void reloadClients()
              }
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
