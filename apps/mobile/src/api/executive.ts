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

function normalize(data: any): ExecutiveAnalytics {
  const rankingsSrc = data?.branchRankings || data?.branch_rankings || data?.topBranches || []
  const rankings = (Array.isArray(rankingsSrc) ? rankingsSrc : []).map((b: any, i: number) => ({
    name: String(b.name || b.branch || b.label || `Branch ${i + 1}`),
    revenue: Number(b.revenue ?? b.total ?? 0),
    rank: Number(b.rank ?? i + 1),
  }))

  return {
    totalNetworkRevenue: Number(
      data?.totalNetworkRevenue ?? data?.revenuePaid ?? data?.revenue_paid ?? data?.revenue ?? 0,
    ),
    volumeTeu: Number(data?.volumeTeu ?? data?.teu ?? data?.volume_teu ?? data?.counts?.teu ?? 0),
    volumeTonnage: Number(
      data?.volumeTonnage ?? data?.tonnage ?? data?.volume_tonnage ?? data?.counts?.tonnage ?? 0,
    ),
    branchRankings: rankings,
    counts: data?.counts || {},
    revenueTrend: data?.revenueTrend || data?.revenue_trend || [],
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
      preset: params.preset || '30d',
      from: params.from,
      to: params.to,
    },
  })
  return data
}
