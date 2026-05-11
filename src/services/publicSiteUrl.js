/**
 * Browser-facing absolute origin for:
 * - Staff deep links (Share as URL → read-only entity views, e.g. /quotations/:id)
 * - Quotation respond links in email → {origin}/api/public/quotations/... (via Vite/nginx /api proxy)
 *
 * Never use path-only API bases (e.g. `/api`) or Docker-internal hostnames here —
 * email `href`s must be absolute http(s).
 */
export function getPublicSiteOrigin() {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return String(window.location.origin).replace(/\/$/, '')
  }
  const publicUrl = String(import.meta.env.VITE_PUBLIC_APP_URL || '')
    .trim()
    .replace(/\/$/, '')
  if (publicUrl.startsWith('http://') || publicUrl.startsWith('https://')) {
    return publicUrl
  }
  const api = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
  if (api.startsWith('http://') || api.startsWith('https://')) {
    return api
  }
  return ''
}
