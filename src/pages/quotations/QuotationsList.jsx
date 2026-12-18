import { useCallback, useMemo, useRef, useState } from 'react'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { useDetailOnView } from '../../hooks/useDetailOnView'
import { useNavigate } from 'react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { format, parseISO } from 'date-fns'
import { useAppStore } from '../../store/useAppStore'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { canUseSalesPipeline } from '../../utils/permissions'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { toastDeletedWithUndo } from '../../utils/undoDelete'
import { Badge } from '../../components/ui/Badge'
import { useHydrated } from '../../hooks/useHydrated'
import { ListPageBody } from '../../components/tables/ListPageBody'
import { Skeleton } from '../../components/ui/Skeleton'
import { QuotationDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { toast } from 'sonner'
import { listClientLabel } from '../../utils/listClientLabel'
import { useLinkedClient } from '../../hooks/useLinkedClient'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'

const columnHelper = createColumnHelper()

export function QuotationsList() {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const clients = useAppStore((s) => s.clients)
  const storeQuotations = useAppStore((s) => s.quotations)
  const enquiries = useAppStore((s) => s.enquiries)
  const users = useAppStore((s) => s.users)
  const crmCounts = useAppStore((s) => s.crmCounts)
  const fetchQuotations = useCallback((opts) => crmApi.apiListQuotations(opts), [])
  const {
    items: apiQuotations,
    loading: listLoading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadQuotations,
    error: listError,
  } = useCrmPaginatedList(fetchQuotations, { enabled: isApiMode() })
  const quotations = isApiMode() ? apiQuotations : storeQuotations
  const pageLoading = isApiMode() ? listLoading : !hydrated
  const deleteQuotation = useAppStore((s) => s.deleteQuotation)

  const [viewRow, setViewRow] = useState(null)
  const { detail: viewDetail, loading: viewLoading } = useDetailOnView(
    viewRow,
    isApiMode() ? crmApi.apiFetchQuotation : null,
  )
  const [deleteId, setDeleteId] = useState(null)
  const printDetailRef = useRef(null)
  const linkedClient = useLinkedClient(viewDetail)

  const resolveClientLabel = useCallback(
    (id) =>
      clients.find((c) => c.id === id)?.companyName ||
      clients.find((c) => c.id === id)?.clientName ||
      '—',
    [clients],
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor('quoteId', { header: 'Quote ID' }),
      columnHelper.accessor((row) => listClientLabel(row, resolveClientLabel), { id: 'client', header: 'Client' }),
      columnHelper.accessor('finalAmount', {
        header: 'Amount',
        cell: (info) => `$${Number(info.getValue() || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => <Badge tone="blue">{info.getValue()}</Badge>,
        filterFn: 'equals',
        meta: {
          filter: 'select',
          filterLabel: 'Status',
          options: ['Draft', 'Sent', 'Accepted', 'Rejected'].map((s) => ({ value: s, label: s })),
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
            <IconButton action="edit" title="Edit quotation" onClick={() => navigate(`/quotations/${row.original.id}/edit`)}>
              {icons.pencil}
            </IconButton>
            <IconButton action="delete" title="Delete quotation" onClick={() => setDeleteId(row.original.id)}>
              {icons.trash}
            </IconButton>
          </div>
        ),
        enableSorting: false,
      }),
    ],
    [navigate, resolveClientLabel],
  )

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Quotations</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">List view — create from the right.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <div className="flex flex-wrap gap-2">
            <ListExportButton
              kind="quotations"
              loadAllRows={() => fetchAllListRows(fetchQuotations)}
              storeRows={storeQuotations}
              clients={clients}
              enquiries={enquiries}
              users={users}
            />
            <Button to="/quotations/new" variant="primary">
              Create quotation
            </Button>
          </div>
        ) : (
          <ListExportButton
            kind="quotations"
            loadAllRows={() => fetchAllListRows(fetchQuotations)}
            storeRows={storeQuotations}
            clients={clients}
            enquiries={enquiries}
            users={users}
          />
        )}
      </div>

      <Card
        title="Quotations"
        subtitle={
          isApiMode() && (crmCounts?.quotations > quotations.length || hasMore)
            ? `Showing ${quotations.length} of ${crmCounts?.quotations}`
            : undefined
        }
        accent="from-red-500 to-amber-400"
      >
        <ListPageBody
          loading={pageLoading}
          error={isApiMode() ? listError : null}
          onRetry={reloadQuotations}
          loadingSubtitle="Loading quotations…"
        >
          <DataTable columns={columns} data={quotations} pageSize={8} />
          {isApiMode() && hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${quotations.length} / ${crmCounts?.quotations ?? '…'})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>

      <Modal open={!!viewRow} title="Quotation details" onClose={() => setViewRow(null)} wide>
        {viewRow ? (
          viewLoading ? (
            <Skeleton className="h-64" />
          ) : (
            <>
              <EntityShareToolbar
                kind="quotation"
                record={viewDetail}
                client={linkedClient.client}
                enquiry={enquiries.find((e) => e.id === viewDetail.enquiryId)}
                printRootRef={printDetailRef}
              />
              <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
                <h2 className="mb-3 hidden text-base font-bold text-slate-900 print:block dark:text-white">
                  Quotation {viewDetail.quoteId || viewDetail.id}
                </h2>
                <QuotationDetailView quotation={viewDetail} clientLabel={linkedClient.label} />
              </div>
            </>
          )
        ) : null}
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        title="Delete quotation?"
        message="The quotation and its lines are removed. You can undo this for 30 days from Recently deleted."
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          void (async () => {
            try {
              const res = await deleteQuotation(deleteId)
              toastDeletedWithUndo('quotation', res, isApiMode() ? reloadQuotations : undefined)
              // The server list does not drop the row by itself.
              if (isApiMode()) void reloadQuotations()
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
