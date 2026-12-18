import { getApiClient, apiPath, unwrapList, pickRecord } from './client'

export type PortalRecord = Record<string, any>

export async function listPortalEnquiries(): Promise<PortalRecord[]> {
  const { data } = await getApiClient().get(apiPath('/portal/enquiries'))
  return unwrapList(data)
}

export async function fetchPortalEnquiry(id: string): Promise<PortalRecord> {
  const { data } = await getApiClient().get(apiPath(`/portal/enquiries/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function listPortalQuotations(): Promise<PortalRecord[]> {
  const { data } = await getApiClient().get(apiPath('/portal/quotations'))
  return unwrapList(data)
}

export async function fetchPortalQuotation(id: string): Promise<PortalRecord> {
  const { data } = await getApiClient().get(apiPath(`/portal/quotations/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function listPortalInvoices(): Promise<PortalRecord[]> {
  const { data } = await getApiClient().get(apiPath('/portal/invoices'))
  return unwrapList(data)
}

export async function fetchPortalInvoice(id: string): Promise<PortalRecord> {
  const { data } = await getApiClient().get(apiPath(`/portal/invoices/${encodeURIComponent(id)}`))
  return pickRecord(data)
}

export async function listPortalShipments(): Promise<PortalRecord[]> {
  const { data } = await getApiClient().get(apiPath('/portal/shipments'))
  return unwrapList(data)
}

export async function fetchPortalShipment(trackingPublicId: string): Promise<PortalRecord> {
  const { data } = await getApiClient().get(
    apiPath(`/portal/shipments/${encodeURIComponent(trackingPublicId)}`),
  )
  return pickRecord(data)
}

export async function createPortalInvoicePaymentLink(invoiceId: string): Promise<{ paymentUrl?: string }> {
  const { data } = await getApiClient().post(
    apiPath(`/portal/invoices/${encodeURIComponent(invoiceId)}/payment-link`),
  )
  return data || {}
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export async function downloadPortalInvoiceDocument(
  invoiceId: string,
  kind: 'invoice' | 'bl',
): Promise<{ base64: string; filename: string }> {
  const { data } = await getApiClient().get(
    apiPath(`/portal/invoices/${encodeURIComponent(invoiceId)}/documents/${kind}`),
    { params: { format: 'pdf' }, responseType: 'arraybuffer' },
  )
  const base64 = arrayBufferToBase64(data as ArrayBuffer)
  return { base64, filename: `${kind}-${invoiceId}.pdf` }
}
