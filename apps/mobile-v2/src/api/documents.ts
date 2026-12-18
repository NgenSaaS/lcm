import { getApiClient, apiPath, unwrapList, pickRecord } from './client'

export type DocumentRecord = Record<string, any>

export async function listQuotations(params?: { limit?: number; offset?: number }): Promise<DocumentRecord[]> {
  const { data } = await getApiClient().get(apiPath('/quotations'), {
    params: { limit: params?.limit ?? 100, offset: params?.offset ?? 0 },
  })
  return unwrapList(data)
}

export async function fetchQuotation(id: string): Promise<DocumentRecord> {
  const { data } = await getApiClient().get(apiPath(`/quotations/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function createQuotation(body: Record<string, unknown>): Promise<DocumentRecord> {
  const { data } = await getApiClient().post(apiPath('/quotations'), body)
  return pickRecord(data)
}

export async function updateQuotation(id: string, body: Record<string, unknown>): Promise<DocumentRecord> {
  const { data } = await getApiClient().put(apiPath(`/quotations/${encodeURIComponent(id)}`), body)
  return pickRecord(data)
}

export async function deleteQuotation(id: string): Promise<void> {
  await getApiClient().delete(apiPath(`/quotations/${encodeURIComponent(id)}`))
}

export async function listInvoices(params?: { limit?: number; offset?: number }): Promise<DocumentRecord[]> {
  const { data } = await getApiClient().get(apiPath('/invoices'), {
    params: { limit: params?.limit ?? 100, offset: params?.offset ?? 0 },
  })
  return unwrapList(data)
}

export async function fetchInvoice(id: string): Promise<DocumentRecord> {
  const { data } = await getApiClient().get(apiPath(`/invoices/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function createInvoice(body: Record<string, unknown>): Promise<DocumentRecord> {
  const { data } = await getApiClient().post(apiPath('/invoices'), body)
  return pickRecord(data)
}

export async function updateInvoice(id: string, body: Record<string, unknown>): Promise<DocumentRecord> {
  const { data } = await getApiClient().put(apiPath(`/invoices/${encodeURIComponent(id)}`), body)
  return pickRecord(data)
}

export async function deleteInvoice(id: string): Promise<void> {
  await getApiClient().delete(apiPath(`/invoices/${encodeURIComponent(id)}`))
}
