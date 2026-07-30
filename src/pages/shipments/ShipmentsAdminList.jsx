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
  containerId: '',
  billOfLading: '',
  carrierScac: '',
  vesselImo: '',
  vesselMmsi: '',
  flightIata: '',
  awbNumber: '',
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
                  carrierTrackingNumber: r.trackingNumber || '',
                  containerId: r.containerId || '',
                  billOfLading: r.billOfLading || '',
                  carrierScac: r.carrierCode || '',
                  vesselImo: r.vesselImo || '',
                  vesselMmsi: r.vesselMmsi || '',
                  flightIata: r.flightIata || '',
                  awbNumber: r.awbNumber || '',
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
          containerId: form.containerId?.trim() || null,
          billOfLading: form.billOfLading?.trim() || null,
          carrierCode: form.carrierScac?.trim() || null,
          trackingNumber: form.carrierTrackingNumber?.trim() || null,
          vesselImo: form.vesselImo?.trim() || null,
          vesselMmsi: form.vesselMmsi?.trim() || null,
          flightIata: form.flightIata?.trim() || null,
          awbNumber: form.awbNumber?.trim() || null,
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

  function subscribeVizion() {
    if (!editing) return
    void (async () => {
      try {
        const result = await crmApi.apiVizionSubscribe({
          shipmentId: editing.id,
          containerId: form.containerId?.trim() || undefined,
          billOfLading: form.billOfLading?.trim() || undefined,
          carrierScac: form.carrierScac?.trim() || undefined,
        })
        if (result?.subscription?.externalRef) {
          toast.success(`Vizion subscribed: ${result.subscription.externalRef}`)
          if (result.shipment) {
            setForm((f) => ({
              ...f,
              containerId: result.shipment.containerId || f.containerId,
              billOfLading: result.shipment.billOfLading || f.billOfLading,
            }))
          }
          await reload()
        } else {
          toast.message(result?.providerResult?.message || 'Subscribe returned no reference')
        }
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Vizion subscribe failed')
      }
    })()
  }

  function refreshPosition(provider) {
    if (!editing) return
    void (async () => {
      try {
        const result = await crmApi.apiRefreshShipmentPosition({
          shipmentId: editing.id,
          provider,
        })
        if (result?.shipment) {
          setForm((f) => ({
            ...f,
            latitude:
              result.shipment.lastLat != null
                ? String(result.shipment.lastLat)
                : result.shipment.latitude != null
                  ? String(result.shipment.latitude)
                  : f.latitude,
            longitude:
              result.shipment.lastLon != null
                ? String(result.shipment.lastLon)
                : result.shipment.longitude != null
                  ? String(result.shipment.longitude)
                  : f.longitude,
            locationLabel: result.shipment.locationLabel || f.locationLabel,
            statusCode: result.shipment.statusCode || f.statusCode,
          }))
        }
        if (result?.status === 'cached') {
          toast.message(result.message || 'Using cached position')
        } else if (result?.providerResult?.status === 'not_configured') {
          toast.message(result.providerResult.message || 'Provider not configured')
        } else if (result?.providerResult?.status === 'error') {
          toast.error(result.providerResult.message || 'Position refresh failed')
        } else {
          toast.success('Position updated')
        }
        await reload()
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Position refresh failed')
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
                  <option value="cargoai">CargoAi AWB</option>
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
          <div className="rounded-md border border-slate-200 p-3 dark:border-slate-700">
            <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              Ocean visibility (Vizion) + position enrich
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Container ID" htmlFor="containerId">
                <Input
                  id="containerId"
                  value={form.containerId}
                  onChange={(e) => setForm((f) => ({ ...f, containerId: e.target.value }))}
                  placeholder="MSCU1234567"
                />
              </FormField>
              <FormField label="Bill of lading" htmlFor="billOfLading">
                <Input
                  id="billOfLading"
                  value={form.billOfLading}
                  onChange={(e) => setForm((f) => ({ ...f, billOfLading: e.target.value }))}
                />
              </FormField>
              <FormField label="Carrier SCAC" htmlFor="carrierScac">
                <Input
                  id="carrierScac"
                  value={form.carrierScac}
                  onChange={(e) => setForm((f) => ({ ...f, carrierScac: e.target.value }))}
                  placeholder="MAEU"
                />
              </FormField>
              <FormField label="Vessel IMO" htmlFor="vesselImo">
                <Input
                  id="vesselImo"
                  value={form.vesselImo}
                  onChange={(e) => setForm((f) => ({ ...f, vesselImo: e.target.value }))}
                />
              </FormField>
              <FormField label="Vessel MMSI" htmlFor="vesselMmsi">
                <Input
                  id="vesselMmsi"
                  value={form.vesselMmsi}
                  onChange={(e) => setForm((f) => ({ ...f, vesselMmsi: e.target.value }))}
                />
              </FormField>
              <FormField label="Flight IATA" htmlFor="flightIata">
                <Input
                  id="flightIata"
                  value={form.flightIata}
                  onChange={(e) => setForm((f) => ({ ...f, flightIata: e.target.value }))}
                  placeholder="SQ321"
                />
              </FormField>
              <FormField label="AWB number" htmlFor="awbNumber">
                <Input
                  id="awbNumber"
                  value={form.awbNumber}
                  onChange={(e) => setForm((f) => ({ ...f, awbNumber: e.target.value }))}
                />
              </FormField>
            </div>
            {editing?.vizionReferenceId ? (
              <p className="mt-2 text-xs text-slate-500">Vizion ref: {editing.vizionReferenceId}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={subscribeVizion}>
                Subscribe container tracking
              </Button>
              <Button type="button" variant="outline" onClick={() => refreshPosition('marinetraffic')}>
                Refresh AIS position
              </Button>
              <Button type="button" variant="outline" onClick={() => refreshPosition('airlabs')}>
                Refresh flight position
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
