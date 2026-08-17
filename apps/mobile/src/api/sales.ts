/**
 * Sales Representative module API.
 * Maps SRS /sales/leads ↔ platform /api/enquiries (pipeline statuses).
 */
import { getApiClient, apiPath, isConflictError } from './client'
import { stageMutation } from '../offline/mutationQueue'

export const PIPELINE_STAGES = [
  'New',
  'Contacted',
  'Proposal Sent',
  'Negotiation',
] as const

export type PipelineStage = (typeof PIPELINE_STAGES)[number]

export type SalesLead = {
  id: string
  companyName: string
  contactPerson: string
  estimatedValue: number | null
  closeTargetDate: string | null
  stage: PipelineStage | string
  updatedAt?: string | null
  raw?: Record<string, unknown>
}

export type CreateLeadInput = {
  companyName: string
  contactPerson: string
  estimatedValue?: number | null
  closeTargetDate?: string | null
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

function normalizeStage(status: unknown): string {
  const s = String(status || 'New')
  const hit = PIPELINE_STAGES.find((p) => p.toLowerCase() === s.toLowerCase())
  if (hit) return hit
  // Map common enquiry statuses onto pipeline buckets
  const lower = s.toLowerCase()
  if (lower.includes('propos')) return 'Proposal Sent'
  if (lower.includes('negot')) return 'Negotiation'
  if (lower.includes('contact') || lower.includes('follow')) return 'Contacted'
  if (lower.includes('new') || lower.includes('open')) return 'New'
  return s
}

export function mapEnquiryToLead(row: any): SalesLead {
  const data = row?.data && typeof row.data === 'object' ? { ...row, ...row.data } : row || {}
  return {
    id: String(data.id || row?.id || ''),
    companyName: String(
      data.companyName || data.partyCompanyName || data.clientName || data.name || '—',
    ),
    contactPerson: String(data.contactPerson || data.contactName || '—'),
    estimatedValue:
      data.targetBudget != null
        ? Number(data.targetBudget)
        : data.expectedValue != null
          ? Number(data.expectedValue)
          : data.estimatedValue != null
            ? Number(data.estimatedValue)
            : null,
    closeTargetDate:
      data.followUpDate || data.closeTargetDate || data.expectedDeliveryDate || null,
    stage: normalizeStage(data.status || data.statusCode),
    updatedAt: data.updatedAt || data.updated_at || null,
    raw: data,
  }
}

/** Prefer SRS path; fall back to platform enquiries. */
async function tryPaths<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  try {
    return await primary()
  } catch (e: any) {
    if (e?.response?.status === 404) return fallback()
    throw e
  }
}

export async function fetchPipeline(): Promise<Record<string, SalesLead[]>> {
  const client = getApiClient()
  const data = await tryPaths(
    async () => (await client.get(apiPath('/sales/pipeline'))).data,
    async () => (await client.get(apiPath('/enquiries'), { params: { limit: 200 } })).data,
  )
  const leads = unwrapList(data).map(mapEnquiryToLead).filter((l) => l.id)
  const grouped: Record<string, SalesLead[]> = {}
  for (const stage of PIPELINE_STAGES) grouped[stage] = []
  for (const lead of leads) {
    const key = PIPELINE_STAGES.includes(lead.stage as PipelineStage)
      ? lead.stage
      : 'New'
    if (!grouped[key]) grouped[key] = []
    grouped[key].push(lead)
  }
  return grouped
}

export async function createLead(input: CreateLeadInput): Promise<SalesLead> {
  const client = getApiClient()
  const body = {
    partyCompanyName: input.companyName,
    contactPerson: input.contactPerson,
    targetBudget: input.estimatedValue ?? undefined,
    followUpDate: input.closeTargetDate || undefined,
    status: 'New',
    companyName: input.companyName,
    estimatedValue: input.estimatedValue,
    closeTargetDate: input.closeTargetDate,
  }
  try {
    const data = await tryPaths(
      async () => (await client.post(apiPath('/sales/leads'), body)).data,
      async () => (await client.post(apiPath('/enquiries'), body)).data,
    )
    return mapEnquiryToLead(data)
  } catch (err: any) {
    if (!err?.response) {
      await stageMutation({
        method: 'POST',
        path: apiPath('/enquiries'),
        body,
      })
      return {
        id: `local_${Date.now()}`,
        companyName: input.companyName,
        contactPerson: input.contactPerson,
        estimatedValue: input.estimatedValue ?? null,
        closeTargetDate: input.closeTargetDate ?? null,
        stage: 'New',
        updatedAt: new Date().toISOString(),
      }
    }
    throw err
  }
}

export async function updateLead(
  id: string,
  patch: Partial<CreateLeadInput> & { stage?: string; updatedAt?: string | null },
): Promise<SalesLead> {
  const client = getApiClient()
  const body: Record<string, unknown> = {
    updatedAt: patch.updatedAt,
  }
  if (patch.companyName != null) {
    body.partyCompanyName = patch.companyName
    body.companyName = patch.companyName
  }
  if (patch.contactPerson != null) body.contactPerson = patch.contactPerson
  if (patch.estimatedValue != null) {
    body.targetBudget = patch.estimatedValue
    body.estimatedValue = patch.estimatedValue
  }
  if (patch.closeTargetDate != null) {
    body.followUpDate = patch.closeTargetDate
    body.closeTargetDate = patch.closeTargetDate
  }
  if (patch.stage != null) body.status = patch.stage

  try {
    const data = await tryPaths(
      async () => (await client.put(apiPath(`/sales/leads/${id}`), body)).data,
      async () => (await client.put(apiPath(`/enquiries/${id}`), body)).data,
    )
    return mapEnquiryToLead(data)
  } catch (err: any) {
    if (isConflictError(err)) throw err
    if (!err?.response) {
      await stageMutation({
        method: 'PUT',
        path: apiPath(`/enquiries/${id}`),
        body,
        updatedAt: patch.updatedAt,
      })
      return {
        id,
        companyName: patch.companyName || '—',
        contactPerson: patch.contactPerson || '—',
        estimatedValue: patch.estimatedValue ?? null,
        closeTargetDate: patch.closeTargetDate ?? null,
        stage: patch.stage || 'New',
        updatedAt: patch.updatedAt,
      }
    }
    throw err
  }
}

export async function deleteLead(id: string, updatedAt?: string | null): Promise<void> {
  const client = getApiClient()
  try {
    await tryPaths(
      async () => {
        await client.delete(apiPath(`/sales/leads/${id}`))
        return null
      },
      async () => {
        await client.delete(apiPath(`/enquiries/${id}`))
        return null
      },
    )
  } catch (err: any) {
    if (isConflictError(err)) throw err
    if (!err?.response) {
      await stageMutation({
        method: 'DELETE',
        path: apiPath(`/enquiries/${id}`),
        updatedAt,
      })
      return
    }
    throw err
  }
}
