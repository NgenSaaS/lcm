// @ts-check

/**
 * Optional API-mode helpers (health probe). Destructive ops require E2E_ALLOW_DESTRUCTIVE=1.
 */
export async function pingApiHealth(request, baseURL = 'http://127.0.0.1:8080') {
  const url = `${String(baseURL).replace(/\/$/, '')}/api/health`
  try {
    const res = await request.get(url, { timeout: 5_000 })
    return res.ok()
  } catch {
    try {
      const res = await request.get(`${String(baseURL).replace(/\/$/, '')}/health`, {
        timeout: 5_000,
      })
      return res.ok()
    } catch {
      return false
    }
  }
}
