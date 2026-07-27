import { useCallback, useMemo, useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useCrmPaginatedList } from '../../hooks/useCrmPaginatedList'
import { SHIPMENT_TRACKING_STATUSES } from '../../constants/shipmentTracking'
import { DataTable } from '../../components/tables/DataTable'
import { ACTION_COLUMN_META, ROW_ACTIONS_CLASS } from '../../components/tables/tableActionColumn'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { FormField } from '../../components/forms/FormField'
import { IconButton } from '../../components/ui/IconButton'
import { icons } from '../../components/icons/TableActionIcons'
import { Skeleton } from '../../components/ui/Skeleton'
import { ListExportButton } from '../../components/export/ExportModal'
import { fetchAllListRows } from '../../services/crmExport'

const columnHelper = createColumnHelper()

function statusTone(code) {
  if (code === 'delivered') return 'green'
  if (code === 'delayed') return 'red'
  if (code === 'in_transit') return 'blue'
  return 'yellow'
}

const emptyEdit = () => ({
  statusCode: 'to_be_picked_up',
  locationLabel: '',
  latitude: '',
  longitude: '',
  carrier: 'fedex',
  carrierTrackingNumber: '',
})

export function ShipmentsAdminList() {
  const fetchShipments = useCallback((opts) => crmApi.apiListShipments(opts), [])
  const {
    items: rows,
    total,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    reload,
  } = useCrmPaginatedList(fetchShipments, { enabled: isApiMode() })

  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyEdit)

  const columns = useMemo(
    () => [
      columnHelper.accessor('trackingPublicId', { header: 'Tracking ID' }),
      columnHelper.accessor('clientName', { header: 'Client' }),
      columnHelper.accessor('invoiceNumber', { header: 'Invoice #' }),
      columnHelper.accessor('statusLabel', {
        header: 'Status',
        cell: (info) => {
          const row = info.row.original
          return <Badge tone={statusTone(row.statusCode)}>{info.getValue() || row.statusCode}</Badge>
        },
      }),
      columnHelper.accessor('locationLabel', {
        header: 'Location',
        cell: (info) => info.getValue() || '—',
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        meta: ACTION_COLUMN_META,
        cell: ({ row }) => (
          <div className={ROW_ACTIONS_CLASS}>
            <IconButton
              action="edit"
              title="Update status / location"
              onClick={() => {
                const r = row.original
                setForm({
                  statusCode: r.statusCode || 'to_be_picked_up',
                  locationLabel: r.locationLabel || '',
                  latitude: r.latitude != null ? String(r.latitude) : '',
                  longitude: r.longitude != null ? String(r.longitude) : '',
                  carrier: 'fedex',
                  carrierTrackingNumber: '',
                })
                setEditing(r)
              }}
            >
              {icons.pencil}
            </IconButton>
          </div>
        ),
        enableSorting: false,
      }),
    ],
    [],
  )

  function saveEdit() {
    if (!editing) return
    void (async () => {
      try {
        await crmApi.apiPatchShipment(editing.id, {
          statusCode: form.statusCode,
          locationLabel: form.locationLabel?.trim() || null,
          latitude: form.latitude === '' ? null : Number(form.latitude),
          longitude: form.longitude === '' ? null : Number(form.longitude),
        })
        toast.success('Shipment updated')
        setEditing(null)
        await reload()
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Update failed')
      }
    })()
  }

  function refreshFromCarrier() {
    if (!editing) return
    const tn = form.carrierTrackingNumber?.trim()
    if (!tn) {
      toast.error('Enter a carrier tracking number')
      return
    }
    void (async () => {
      try {
        const result = await crmApi.apiTrackCarrier({
          carrier: form.carrier,
          trackingNumber: tn,
          shipmentId: editing.id,
          applyToShipment: true,
        })
        if (result?.shipment) {
          setForm((f) => ({
            ...f,
            statusCode: result.shipment.statusCode || f.statusCode,
            locationLabel: result.shipment.locationLabel || f.locationLabel,
          }))
          toast.success(
            result.mappedStatusCode
              ? `Updated from ${form.carrier}: ${result.mappedStatusCode}`
              : result.message || 'Carrier response received',
          )
          await reload()
        } else {
          toast.message(result?.message || result?.statusDetail || 'Tracked (shipment not updated)')
        }
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Carrier track failed')
      }
    })()
  }

  if (!isApiMode()) {
    return (
      <Card title="Shipments (admin)" accent="from-blue-600 to-slate-800">
        <p className="text-sm text-slate-600">Connect the app to the API to manage shipment tracking.</p>
      </Card>
    )
  }

  if (loading) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Shipments</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">Loading shipments…</p>
        </div>
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--lcm-text,#0f172a)]">Shipments</h1>
          <p className="text-sm text-[var(--lcm-text-muted,#556174)]">
            Tracking rows appear when an invoiced invoice is posted with a client and payment status. Update status and location for
            client visibility on the portal.
          </p>
        </div>
        <ListExportButton kind="shipments" loadAllRows={() => fetchAllListRows(fetchShipments)} storeRows={rows} />
      </div>
      <Card
        title="Shipment registry"
        subtitle={
          hasMore || total > rows.length
            ? `Showing ${rows.length} of ${total} (newest first). Load more for older rows.`
            : `${rows.length} shipment${rows.length === 1 ? '' : 's'}`
        }
        accent="from-violet-600 to-indigo-900"
      >
        <DataTable columns={columns} data={rows} pageSize={10} />
        {hasMore ? (
          <div className="mt-4 flex justify-center">
            <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? 'Loading…' : `Load more (${rows.length} / ${total})`}
            </Button>
          </div>
        ) : null}
      </Card>

      <Modal open={!!editing} title="Edit shipment" onClose={() => setEditing(null)} wide>
        <div className="grid max-w-lg gap-3">
          <FormField label="Status" htmlFor="statusCode">
            <Select id="statusCode" value={form.statusCode} onChange={(e) => setForm((f) => ({ ...f, statusCode: e.target.value }))}>
              {SHIPMENT_TRACKING_STATUSES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Location label" htmlFor="locationLabel">
            <Input
              id="locationLabel"
              value={form.locationLabel}
              onChange={(e) => setForm((f) => ({ ...f, locationLabel: e.target.value }))}
              placeholder="e.g. Port of Singapore"
            />
          </FormField>
          <div className="rounded-md border border-slate-200 p-3 dark:border-slate-700">
            <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              Carrier refresh (FedEx / DHL)
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Carrier" htmlFor="carrier">
                <Select
                  id="carrier"
                  value={form.carrier}
                  onChange={(e) => setForm((f) => ({ ...f, carrier: e.target.value }))}
                >
                  <option value="fedex">FedEx</option>
                  <option value="dhl">DHL</option>
                </Select>
              </FormField>
              <FormField label="Tracking number" htmlFor="carrierTrackingNumber">
                <Input
                  id="carrierTrackingNumber"
                  value={form.carrierTrackingNumber}
                  onChange={(e) => setForm((f) => ({ ...f, carrierTrackingNumber: e.target.value }))}
                  placeholder="Carrier AWB / tracking #"
                />
              </FormField>
            </div>
            <div className="mt-2">
              <Button type="button" variant="outline" onClick={refreshFromCarrier}>
                Refresh from carrier
              </Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Latitude" htmlFor="latitude">
              <Input
                id="latitude"
                value={form.latitude}
                onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))}
                placeholder="-90 — 90"
              />
            </FormField>
            <FormField label="Longitude" htmlFor="longitude">
              <Input
                id="longitude"
                value={form.longitude}
                onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))}
                placeholder="-180 — 180"
              />
            </FormField>
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={saveEdit}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
