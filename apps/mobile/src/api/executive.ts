/**
 * Boss Console — read-only executive analytics (REQ 3.5).
 * Maps GET /executive/analytics ↔ /api/analytics/dashboard + reports.
 */
import { getApiClient, apiPath } from './client'

export type ExecutiveAnalytics = {
  totalNetworkRevenue: number
  volumeTeu: number
  volumeTonnage: number
  branchRankings: { name: string; revenue: number; rank: number }[]
  counts: Record<string, number>
  revenueTrend: { name: string; revenue: number }[]
  enquiryByStatus: Record<string, number>
  raw?: unknown
}

export async function fetchExecutiveAnalytics(): Promise<ExecutiveAnalytics> {
  const client = getApiClient()
  try {
    const { data } = await client.get(apiPath('/executive/analytics'))
    return normalize(data)
  } catch (e: any) {
    if (e?.response?.status !== 404) throw e
    const { data } = await client.get(apiPath('/analytics/dashboard'))
    return normalize(data)
  }
}

function asList(raw: unknown): any[] {
  return Array.isArray(raw) ? raw : []
}

function normalize(data: any): ExecutiveAnalytics {
  const rankingsSrc = data?.branchRankings || data?.branch_rankings || data?.topBranches || []
  const rankings = asList(rankingsSrc).map((b: any, i: number) => ({
    name: String(b.name || b.branch || b.label || `Branch ${i + 1}`),
    revenue: Number(b.revenue ?? b.total ?? 0) || 0,
    rank: Number(b.rank ?? i + 1) || i + 1,
  }))

  const counts = (data?.counts && typeof data.counts === 'object' ? data.counts : {}) as Record<
    string,
    number
  >

  return {
    totalNetworkRevenue: Number(
      data?.totalNetworkRevenue ?? data?.revenuePaid ?? data?.revenue_paid ?? data?.revenue ?? 0,
    ) || 0,
    volumeTeu: Number(data?.volumeTeu ?? data?.teu ?? data?.volume_teu ?? counts.teu ?? 0) || 0,
    volumeTonnage: Number(
      data?.volumeTonnage ?? data?.tonnage ?? data?.volume_tonnage ?? counts.tonnage ?? 0,
    ) || 0,
    branchRankings: rankings,
    counts,
    revenueTrend: asList(data?.revenueTrend || data?.revenue_trend),
    enquiryByStatus: data?.enquiryByStatus || data?.enquiry_by_status || {},
    raw: data,
  }
}

export async function fetchDashboard() {
  return (await getApiClient().get(apiPath('/analytics/dashboard'))).data
}

export async function fetchReportsBundle(params: {
  preset?: string
  from?: string
  to?: string
} = {}) {
  const { data } = await getApiClient().get(apiPath('/analytics/reports'), {
    params: {
      preset: params.preset || 'ytd',
      from: params.from,
      to: params.to,
    },
  })
  return data
}
