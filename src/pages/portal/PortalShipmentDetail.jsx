import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet'
import L from 'leaflet'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'

import 'leaflet/dist/leaflet.css'

// Fix default marker URLs when bundling (Leaflet 1.x)
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
})

function statusTone(code) {
  if (code === 'delivered') return 'green'
  if (code === 'delayed') return 'red'
  if (code === 'in_transit') return 'blue'
  return 'yellow'
}

export function PortalShipmentDetail() {
  const { trackingPublicId } = useParams()
  const [row, setRow] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isApiMode() || !trackingPublicId) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        const data = await crmApi.apiPortalShipmentDetail(trackingPublicId)
        setRow(data)
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Shipment not found')
        setRow(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [trackingPublicId])

  const mapCenter = useMemo(() => {
    if (!row?.latitude || !row?.longitude) return null
    return [Number(row.latitude), Number(row.longitude)]
  }, [row])

  if (!isApiMode()) {
    return (
      <Card title="Shipment" accent="from-blue-600 to-slate-700">
        <p className="text-sm text-slate-600">API mode required.</p>
      </Card>
    )
  }

  if (loading) {
    return <Skeleton className="h-96" />
  }

  if (!row) {
    return (
      <div className="space-y-4">
        <p className="text-slate-600 dark:text-slate-400">Shipment could not be loaded.</p>
        <Button to="/portal/shipments" variant="primary">
          Back to list
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/portal/shipments" className="text-sm font-medium text-[var(--color-va-blue)] hover:underline">
            ← All shipments
          </Link>
          <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">Tracking {row.trackingPublicId}</h2>
          <p className="text-sm text-slate-500">Invoice {row.invoiceId}</p>
        </div>
        <Badge tone={statusTone(row.statusCode)}>{row.statusLabel || row.statusCode}</Badge>
      </div>

      <Card title="Status" accent="from-amber-500 to-slate-800">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Location</dt>
            <dd className="text-slate-900 dark:text-slate-100">{row.locationLabel || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Last update</dt>
            <dd className="text-slate-900 dark:text-slate-100">{row.lastStatusAt ? String(row.lastStatusAt) : '—'}</dd>
          </div>
        </dl>
      </Card>

      {mapCenter ? (
        <Card title="View on map" subtitle="OpenStreetMap — approximate position" accent="from-green-600 to-slate-900">
          <div className="h-[320px] w-full overflow-hidden rounded-none border border-slate-200 dark:border-slate-600">
            <MapContainer center={mapCenter} zoom={6} className="h-full w-full" scrollWheelZoom>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <Marker position={mapCenter}>
                <Popup>{row.locationLabel || 'Current position'}</Popup>
              </Marker>
            </MapContainer>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            <a
              className="text-[var(--color-va-blue)] underline-offset-2 hover:underline"
              href={`https://www.openstreetmap.org/?mlat=${mapCenter[0]}&mlon=${mapCenter[1]}#map=10/${mapCenter[0]}/${mapCenter[1]}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in larger map
            </a>
          </p>
        </Card>
      ) : (
        <Card title="Map" subtitle="No coordinates yet — operations will update location periodically">
          <p className="text-sm text-slate-600 dark:text-slate-400">Check back soon for live map tracking.</p>
        </Card>
      )}
    </div>
  )
}
