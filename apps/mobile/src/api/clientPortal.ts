/**
 * Client Portal module API.
 * Maps SRS /client/* ↔ /api/portal/* (+ auth profile updates).
 */
import { getApiClient, apiPath, isConflictError } from './client'
import { stageMutation } from '../offline/mutationQueue'

export type QuoteRequest = {
  id: string
  origin: string
  destination: string
  weightKg: number | null
  volumeCbm: number | null
  status: string
  createdAt: string | null
  updatedAt?: string | null
}

export type ActiveShipment = {
  id: string
  trackingId: string
  status: string
  location: string
  milestones: { label: string; done: boolean; at?: string | null }[]
  updatedAt?: string | null
  raw?: Record<string, unknown>
}

export type ClientProfile = {
  name: string
  email: string
  phone?: string | null
  notifyPush: boolean
  notifyEmail: boolean
  deliveryAddress?: string | null
}

export type CreateQuoteInput = {
  origin: string
  destination: string
  weightKg?: number | null
  volumeCbm?: number | null
}

function unwrapList(data: unknown): any[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>
    if (Array.isArray(d.items)) return d.items
    if (Array.isArray(d.data)) return d.data
    if (Array.isArray(d.results)) return d.results
  }
  return []
}

function mapShipment(row: any): ActiveShipment {
  const d = row?.data && typeof row.data === 'object' ? { ...row, ...row.data } : row || {}
  const status = String(d.status || d.statusCode || 'In transit')
  const milestones = Array.isArray(d.milestones)
    ? d.milestones.map((m: any) => ({
        label: String(m.label || m.name || m.stage || 'Step'),
        done: Boolean(m.done || m.completed || m.status === 'done'),
        at: m.at || m.timestamp || null,
      }))
    : defaultMilestones(status)

  return {
    id: String(d.id || row?.id || ''),
    trackingId: String(d.trackingPublicId || d.tracking_public_id || d.trackingId || d.id || ''),
    status,
    location: String(d.currentLocation || d.location || d.lastEvent || status),
    milestones,
    updatedAt: d.updatedAt || d.updated_at || null,
    raw: d,
  }
}

function defaultMilestones(status: string) {
  const s = status.toLowerCase()
  const steps = ['Booked', 'Origin depart', 'In transit', 'Customs', 'Delivered']
  let doneThrough = 1
  if (s.includes('deliver')) doneThrough = 5
  else if (s.includes('custom')) doneThrough = 4
  else if (s.includes('transit') || s.includes('ocean') || s.includes('sail')) doneThrough = 3
  else if (s.includes('depart') || s.includes('gate')) doneThrough = 2
  return steps.map((label, i) => ({ label, done: i < doneThrough, at: null as string | null }))
}

function mapQuote(row: any): QuoteRequest {
  const d = row?.data && typeof row.data === 'object' ? { ...row, ...row.data } : row || {}
  return {
    id: String(d.id || ''),
    origin: String(d.origin || d.originPortCode || d.originCity || '—'),
    destination: String(d.destination || d.destPortCode || d.destCity || '—'),
    weightKg:
      d.grossWeightKg != null
        ? Number(d.grossWeightKg)
        : d.weightKg != null
          ? Number(d.weightKg)
          : null,
    volumeCbm: d.volumeCbm != null ? Number(d.volumeCbm) : null,
    status: String(d.status || 'Pending'),
    createdAt: d.createdAt || d.inquiryDate || null,
    updatedAt: d.updatedAt || null,
  }
}

export async function fetchActiveShipments(): Promise<ActiveShipment[]> {
  const client = getApiClient()
  try {
    const { data } = await client.get(apiPath('/client/shipments/active'))
    return unwrapList(data).map(mapShipment)
  } catch (e: any) {
    if (e?.response?.status !== 404) throw e
    const { data } = await client.get(apiPath('/portal/shipments'))
    return unwrapList(data)
      .map(mapShipment)
      .filter((s) => {
        const st = s.status.toLowerCase()
        return !st.includes('deliver') && !st.includes('closed') && !st.includes('cancel')
      })
  }
}

export async function requestQuote(input: CreateQuoteInput): Promise<QuoteRequest> {
  const client = getApiClient()
  const body = {
    origin: input.origin,
    destination: input.destination,
    weightKg: input.weightKg,
    volumeCbm: input.volumeCbm,
    grossWeightKg: input.weightKg,
    originPortCode: input.origin,
    destPortCode: input.destination,
  }
  try {
    const { data } = await client.post(apiPath('/client/quotes/request'), body)
    return mapQuote(data)
  } catch (err: any) {
    if (err?.response?.status === 404 || !err?.response) {
      await stageMutation({
        method: 'POST',
        path: apiPath('/client/quotes/request'),
        body,
      })
      return {
        id: `cq_${Date.now()}`,
        origin: input.origin,
        destination: input.destination,
        weightKg: input.weightKg ?? null,
        volumeCbm: input.volumeCbm ?? null,
        status: err?.response ? 'Pending' : 'Pending (offline)',
        createdAt: new Date().toISOString(),
      }
    }
    throw err
  }
}

export async function cancelQuote(id: string, updatedAt?: string | null): Promise<void> {
  const client = getApiClient()
  try {
    await client.delete(apiPath(`/client/quotes/${id}`))
  } catch (err: any) {
    if (isConflictError(err)) throw err
    if (!err?.response || err?.response?.status === 404) {
      await stageMutation({
        method: 'DELETE',
        path: apiPath(`/client/quotes/${id}`),
        updatedAt,
      })
      return
    }
    throw err
  }
}

export async function fetchClientQuotes(): Promise<QuoteRequest[]> {
  const client = getApiClient()
  try {
    const { data } = await client.get(apiPath('/portal/quotations'), { params: { limit: 50 } })
    return unwrapList(data).map(mapQuote)
  } catch {
    return []
  }
}

export async function updateClientProfile(patch: Partial<ClientProfile>): Promise<ClientProfile> {
  const client = getApiClient()
  const body = {
    name: patch.name,
    phone: patch.phone,
    notifyPush: patch.notifyPush,
    notifyEmail: patch.notifyEmail,
    deliveryAddress: patch.deliveryAddress,
    preferredNotifications: {
      push: patch.notifyPush,
      email: patch.notifyEmail,
    },
  }
  try {
    const { data } = await client.put(apiPath('/client/profile'), body)
    return {
      name: data.name || patch.name || '',
      email: data.email || '',
      phone: data.phone ?? patch.phone,
      notifyPush: Boolean(data.notifyPush ?? patch.notifyPush),
      notifyEmail: Boolean(data.notifyEmail ?? patch.notifyEmail),
      deliveryAddress: data.deliveryAddress ?? patch.deliveryAddress,
    }
  } catch (err: any) {
    if (err?.response?.status === 404) {
      await stageMutation({ method: 'PUT', path: apiPath('/client/profile'), body })
      return {
        name: patch.name || '',
        email: '',
        phone: patch.phone,
        notifyPush: Boolean(patch.notifyPush),
        notifyEmail: Boolean(patch.notifyEmail),
        deliveryAddress: patch.deliveryAddress,
      }
    }
    throw err
  }
}
