import { useCallback, useMemo, useRef, useState } from 'react'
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
import { isInvoiceOverdue } from '../../utils/metrics'
import { InvoiceDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { useDetailOnView } from '../../hooks/useDetailOnView'
import { InvoiceDocumentDownloads } from './InvoiceDocumentDownloads'
import { toast } from 'sonner'
import { listClientLabel } from '../../utils/listClientLabel'
import { useLinkedClient } from '../../hooks/useLinkedClient'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'

function payTone(row) {
  const st = row.paymentStatus
  if (st === 'Paid') return 'green'
  if (st === 'Overdue' || isInvoiceOverdue(row)) return 'red'
  return 'yellow'
}

const columnHelper = createColumnHelper()

export function InvoicesList() {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const clients = useAppStore((s) => s.clients)
  const storeInvoices = useAppStore((s) => s.invoices)
  const enquiries = useAppStore((s) => s.enquiries)
  const quotations = useAppStore((s) => s.quotations)
  const users = useAppStore((s) => s.users)
  const crmCounts = useAppStore((s) => s.crmCounts)
  const deleteInvoice = useAppStore((s) => s.deleteInvoice)
  const fetchInvoices = useCallback((opts) => crmApi.apiListInvoices(opts), [])
  const {
    items: apiInvoices,
    loading: listLoading,
    loadingMore,
    hasMore,
    loadMore,
    reload: reloadInvoices,
    error: listError,
  } = useCrmPaginatedList(fetchInvoices, { enabled: isApiMode() })
  const invoices = isApiMode() ? apiInvoices : storeInvoices
  const pageLoading = isApiMode() ? listLoading : !hydrated

  const [viewRow, setViewRow] = useState(null)
  const { detail: viewDetail, loading: viewLoading } = useDetailOnView(
    viewRow,
    isApiMode() ? crmApi.apiFetchInvoice : null,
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
      columnHelper.accessor('invoiceId', { header: 'Invoice ID' }),
      columnHelper.accessor((row) => listClientLabel(row, resolveClientLabel), { id: 'client', header: 'Client' }),
      columnHelper.accessor('totalAmount', {
        header: 'Total',
        cell: (info) => `$${Number(info.getValue() || 0).toFixed(2)}`,
      }),
      columnHelper.accessor('dueAmount', {
        header: 'Due',
        cell: (info) => `$${Number(info.getValue() || 0).toFixed(2)}`,
      }),
      columnHelper.accessor('paymentStatus', {
        header: 'Status',
        cell: ({ row }) => <Badge tone={payTone(row.original)}>{row.original.paymentStatus}</Badge>,
        filterFn: 'equals',
        meta: {
          filter: 'select',
          filterLabel: 'Status',
          options: [
            { value: 'Paid', label: 'Paid' },
            { value: 'Pending', label: 'Pending' },
            { value: 'Overdue', label: 'Overdue' },
          ],
        },
      }),
      columnHelper.accessor('dueDate', {
        header: 'Due date',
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
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton action="view" title="View details" onClick={() => setViewRow(row.original)}>
              {icons.eye}
            </IconButton>
            <IconButton action="edit" title="Edit invoice" onClick={() => navigate(`/invoices/${row.original.id}/edit`)}>
              {icons.pencil}
            </IconButton>
            <IconButton action="delete" title="Delete invoice" onClick={() => setDeleteId(row.original.id)}>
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
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Invoices</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">List view — create from the right.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <div className="flex flex-wrap gap-2">
            <ListExportButton
              kind="invoices"
              loadAllRows={() => fetchAllListRows(fetchInvoices)}
              storeRows={storeInvoices}
              clients={clients}
              enquiries={enquiries}
              quotations={quotations}
              users={users}
            />
            {isApiMode() ? (
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  try {
                    const blob = await crmApi.apiExportInvoicesGlCsv({ paid: 'all' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'invoices-gl.csv'
                    a.click()
                    URL.revokeObjectURL(url)
                    toast.success('Accounting export downloaded')
                  } catch (e) {
                    const d = e?.response?.data?.detail
                    toast.error(typeof d === 'string' ? d : e?.message || 'GL export failed')
                  }
                }}
              >
                Export for accounting (CSV)
              </Button>
            ) : null}
            <Button to="/invoices/new" variant="primary">
              Create invoice
            </Button>
          </div>
        ) : (
          <ListExportButton
            kind="invoices"
            loadAllRows={() => fetchAllListRows(fetchInvoices)}
            storeRows={storeInvoices}
            clients={clients}
            enquiries={enquiries}
            quotations={quotations}
            users={users}
          />
        )}
      </div>

      <Card
        title="Invoices"
        subtitle={
          isApiMode() && (crmCounts?.invoices > invoices.length || hasMore)
            ? `Showing ${invoices.length} of ${crmCounts?.invoices}`
            : undefined
        }
        accent="from-blue-600 to-red-600"
      >
        <ListPageBody
          loading={pageLoading}
          error={isApiMode() ? listError : null}
          onRetry={reloadInvoices}
          loadingSubtitle="Loading invoices…"
        >
          <DataTable columns={columns} data={invoices} pageSize={8} />
          {isApiMode() && hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : `Load more (${invoices.length} / ${crmCounts?.invoices ?? '…'})`}
              </Button>
            </div>
          ) : null}
        </ListPageBody>
      </Card>

      <Modal open={!!viewRow} title="Invoice details" onClose={() => setViewRow(null)} wide>
        {viewRow ? (
          viewLoading ? (
            <Skeleton className="h-64" />
          ) : (
            <>
              <EntityShareToolbar
                kind="invoice"
                record={viewDetail}
                client={linkedClient.client}
                printRootRef={printDetailRef}
              />
              {isApiMode() ? (
                <div className="mb-4">
                  <InvoiceDocumentDownloads invoiceId={viewDetail.id} />
                </div>
              ) : null}
              <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
                <h2 className="mb-3 hidden text-base font-bold text-slate-900 print:block dark:text-white">
                  Invoice {viewDetail.invoiceId || viewDetail.id}
                </h2>
                <InvoiceDetailView invoice={viewDetail} clientLabel={linkedClient.label} />
              </div>
            </>
          )
        ) : null}
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        title="Delete invoice?"
        message="The invoice, its lines and its shipments are removed. You can undo this for 30 days from Recently deleted."
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          void (async () => {
            try {
              const res = await deleteInvoice(deleteId)
              toastDeletedWithUndo('invoice', res, isApiMode() ? reloadInvoices : undefined)
              // The server list does not drop the row by itself.
              if (isApiMode()) void reloadInvoices()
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
