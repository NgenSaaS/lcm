import { getApiClient } from './client'

export async function fetchDashboard() {
  const { data } = await getApiClient().get('/api/analytics/dashboard')
  return data
}

export async function fetchReportsBundle(params: {
  preset?: string
  from?: string
  to?: string
} = {}) {
  const { data } = await getApiClient().get('/api/analytics/reports', {
    params: {
      preset: params.preset || '30d',
      from: params.from,
      to: params.to,
    },
  })
  return data
}
