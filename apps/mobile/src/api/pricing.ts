/**
 * Pricing Analyst module API.
 * Tariffs: SRS /pricing/tariffs (fallback local+queue when route absent).
 * Pending quotes: SRS /pricing/quotes/pending ↔ /api/quotations.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { getApiClient, apiPath, isConflictError } from './client'
import { stageMutation } from '../offline/mutationQueue'

export type Tariff = {
  id: string
  originPort: string
  destinationPort: string
  carrier: string
  equipmentType: string
  validUntil: string | null
  baseRate?: number | null
  fuelSurcharge?: number | null
  handlingFee?: number | null
  markupPercent?: number | null
  updatedAt?: string | null
}

export type PendingQuote = {
  id: string
  clientName: string
  lane: string
  status: string
  requestedAt: string | null
  amount: number | null
  updatedAt?: string | null
  raw?: Record<string, unknown>
}

export type CreateTariffInput = {
  originPort: string
  destinationPort: string
  carrier: string
  equipmentType: string
  validUntil?: string | null
  baseRate?: number | null
  fuelSurcharge?: number | null
  handlingFee?: number | null
  markupPercent?: number | null
}

const LOCAL_TARIFFS = 'lcm.pricing.localTariffs'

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

async function loadLocalTariffs(): Promise<Tariff[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_TARIFFS)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

async function saveLocalTariffs(items: Tariff[]) {
  await AsyncStorage.setItem(LOCAL_TARIFFS, JSON.stringify(items))
}

function mapTariff(row: any): Tariff {
  const d = row?.data && typeof row.data === 'object' ? { ...row, ...row.data } : row || {}
  return {
    id: String(d.id || ''),
    originPort: String(d.originPort || d.originPortCode || d.origin || '—'),
    destinationPort: String(d.destinationPort || d.destPortCode || d.destination || '—'),
    carrier: String(d.carrier || d.shippingLine || d.seaShippingLinePreference || '—'),
    equipmentType: String(d.equipmentType || d.seaContainerType || d.containerType || '40HC'),
    validUntil: d.validUntil || d.valid_until || d.expiryDate || null,
    baseRate: d.baseRate != null ? Number(d.baseRate) : d.rate != null ? Number(d.rate) : null,
    fuelSurcharge: d.fuelSurcharge != null ? Number(d.fuelSurcharge) : null,
    handlingFee: d.handlingFee != null ? Number(d.handlingFee) : null,
    markupPercent: d.markupPercent != null ? Number(d.markupPercent) : null,
    updatedAt: d.updatedAt || d.updated_at || null,
  }
}

function mapQuote(row: any): PendingQuote {
  const d = row?.data && typeof row.data === 'object' ? { ...row, ...row.data } : row || {}
  const origin = d.originPortCode || d.origin || ''
  const dest = d.destPortCode || d.destination || ''
  return {
    id: String(d.id || row?.id || ''),
    clientName: String(d.clientName || d.partyCompanyName || d.companyName || 'Client'),
    lane: origin && dest ? `${origin} → ${dest}` : String(d.lane || d.enquiryId || '—'),
    status: String(d.status || 'Pending'),
    requestedAt: d.createdAt || d.inquiryDate || d.requestedAt || null,
    amount: d.totalAmount != null ? Number(d.totalAmount) : d.amount != null ? Number(d.amount) : null,
    updatedAt: d.updatedAt || d.updated_at || null,
    raw: d,
  }
}

export async function fetchPendingQuotes(): Promise<PendingQuote[]> {
  const client = getApiClient()
  try {
    const { data } = await client.get(apiPath('/pricing/quotes/pending'))
    return unwrapList(data).map(mapQuote)
  } catch (e: any) {
    if (e?.response?.status !== 404) throw e
    const { data } = await client.get(apiPath('/quotations'), { params: { limit: 100 } })
    return unwrapList(data)
      .map(mapQuote)
      .filter((q) => {
        const s = q.status.toLowerCase()
        return s.includes('pend') || s.includes('draft') || s.includes('request') || s === 'new'
      })
  }
}

export async function fetchTariffs(): Promise<Tariff[]> {
  const client = getApiClient()
  try {
    const { data } = await client.get(apiPath('/pricing/tariffs'))
    return unwrapList(data).map(mapTariff)
  } catch (e: any) {
    if (e?.response?.status === 404 || !e?.response) {
      return loadLocalTariffs()
    }
    throw e
  }
}

export async function createTariff(input: CreateTariffInput): Promise<Tariff> {
  const client = getApiClient()
  const body = { ...input }
  try {
    const { data } = await client.post(apiPath('/pricing/tariffs'), body)
    return mapTariff(data)
  } catch (err: any) {
    if (err?.response?.status === 404 || !err?.response) {
      const local: Tariff = {
        id: `tariff_${Date.now()}`,
        ...input,
        validUntil: input.validUntil ?? null,
        updatedAt: new Date().toISOString(),
      }
      const list = await loadLocalTariffs()
      list.unshift(local)
      await saveLocalTariffs(list)
      if (!err?.response) {
        await stageMutation({
          method: 'POST',
          path: apiPath('/pricing/tariffs'),
          body,
        })
      }
      return local
    }
    throw err
  }
}

export async function updateTariff(
  id: string,
  patch: Partial<CreateTariffInput> & { updatedAt?: string | null },
): Promise<Tariff> {
  const client = getApiClient()
  try {
    const { data } = await client.put(apiPath(`/pricing/tariffs/${id}`), patch)
    return mapTariff(data)
  } catch (err: any) {
    if (isConflictError(err)) throw err
    if (err?.response?.status === 404 || !err?.response) {
      const list = await loadLocalTariffs()
      const idx = list.findIndex((t) => t.id === id)
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...patch, updatedAt: new Date().toISOString() }
        await saveLocalTariffs(list)
        if (!err?.response) {
          await stageMutation({
            method: 'PUT',
            path: apiPath(`/pricing/tariffs/${id}`),
            body: patch,
            updatedAt: patch.updatedAt,
          })
        }
        return list[idx]
      }
    }
    throw err
  }
}

export async function deleteTariff(id: string, updatedAt?: string | null): Promise<void> {
  const client = getApiClient()
  try {
    await client.delete(apiPath(`/pricing/tariffs/${id}`))
  } catch (err: any) {
    if (isConflictError(err)) throw err
    if (err?.response?.status === 404 || !err?.response) {
      const list = await loadLocalTariffs()
      await saveLocalTariffs(list.filter((t) => t.id !== id))
      if (!err?.response) {
        await stageMutation({
          method: 'DELETE',
          path: apiPath(`/pricing/tariffs/${id}`),
          updatedAt,
        })
      }
      return
    }
    throw err
  }
}
