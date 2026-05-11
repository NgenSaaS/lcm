/**
 * True when the app should use FastAPI for auth and CRM data.
 *
 * Axios calls use paths like `/api/clients`; `VITE_API_BASE_URL` stays empty when Vite/nginx proxies `/api`.
 * - Non-empty `VITE_API_BASE_URL` → API mode (cross-origin OK if CORS configured).
 * - `VITE_USE_BACKEND_API=true` → API mode in **dev** (e.g. docker-compose + Vite proxy).
 * - Empty URL in **production** builds → API mode unless `VITE_LOCAL_CRM_ONLY=true`.
 * - Empty in dev without flags → local JSON demo.
 */
export function isApiMode() {
  const localOnly = String(import.meta.env.VITE_LOCAL_CRM_ONLY ?? '')
    .trim()
    .toLowerCase()
  if (localOnly === 'true' || localOnly === '1' || localOnly === 'yes') {
    return false
  }
  const useBackend = String(import.meta.env.VITE_USE_BACKEND_API ?? '')
    .trim()
    .toLowerCase()
  if (useBackend === 'true' || useBackend === '1' || useBackend === 'yes') {
    return true
  }
  const u = String(import.meta.env.VITE_API_BASE_URL ?? '').trim()
  if (u) return true
  return import.meta.env.PROD === true
}
