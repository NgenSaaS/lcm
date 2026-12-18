import { getApiClient, apiPath, unwrapList, pickRecord } from './client'
import { asArray } from '../utils/safe'

export type ClientRecord = Record<string, any>
export type EnquiryRecord = Record<string, any>
export type UserRecord = Record<string, any>

export async function listClients(params?: { limit?: number; offset?: number }): Promise<ClientRecord[]> {
  const { data } = await getApiClient().get(apiPath('/clients'), {
    params: { limit: params?.limit ?? 100, offset: params?.offset ?? 0 },
  })
  return unwrapList(data)
}

export async function fetchClient(id: string): Promise<ClientRecord> {
  const { data } = await getApiClient().get(apiPath(`/clients/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function createClient(body: Record<string, unknown>): Promise<ClientRecord> {
  const { data } = await getApiClient().post(apiPath('/clients'), body)
  return pickRecord(data)
}

export async function updateClient(id: string, body: Record<string, unknown>): Promise<ClientRecord> {
  const { data } = await getApiClient().put(apiPath(`/clients/${encodeURIComponent(id)}`), body)
  return pickRecord(data)
}

export async function deleteClient(id: string): Promise<void> {
  await getApiClient().delete(apiPath(`/clients/${encodeURIComponent(id)}`))
}

export async function listEnquiries(params?: {
  limit?: number
  offset?: number
  clientId?: string
}): Promise<EnquiryRecord[]> {
  const { data } = await getApiClient().get(apiPath('/enquiries'), {
    params: {
      limit: params?.limit ?? 100,
      offset: params?.offset ?? 0,
      ...(params?.clientId ? { clientId: params.clientId } : {}),
    },
  })
  return unwrapList(data)
}

export async function fetchEnquiry(id: string): Promise<EnquiryRecord> {
  const { data } = await getApiClient().get(apiPath(`/enquiries/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function createEnquiry(body: Record<string, unknown>): Promise<EnquiryRecord> {
  const { data } = await getApiClient().post(apiPath('/enquiries'), body)
  return pickRecord(data)
}

export async function updateEnquiry(id: string, body: Record<string, unknown>): Promise<EnquiryRecord> {
  const { data } = await getApiClient().put(apiPath(`/enquiries/${encodeURIComponent(id)}`), body)
  return pickRecord(data)
}

export async function listUsers(category: 'app' | 'client' | 'all' = 'app'): Promise<UserRecord[]> {
  const { data } = await getApiClient().get(apiPath('/users'), {
    params: { category, limit: 200, offset: 0 },
  })
  return unwrapList(data)
}

export function pricingUsers(users: UserRecord[]) {
  return asArray<UserRecord>(users).filter((u) => {
    const role = String(u.role || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
    return role === 'pricing'
  })
}
