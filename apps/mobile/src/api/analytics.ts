import { getApiClient, apiPath } from './client'

/** @deprecated Prefer executive.ts — kept for existing home/reports imports */
export async function fetchDashboard() {
  const { data } = await getApiClient().get(apiPath('/analytics/dashboard'))
  return data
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
