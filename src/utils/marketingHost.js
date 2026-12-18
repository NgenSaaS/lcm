/**
 * Apex / marketing host detection for ROOT_DOMAIN landing vs tenant CRM login.
 * Tenant pattern: `{slug}.{VITE_ROOT_DOMAIN}` (single-label slug).
 */
export function isMarketingHost() {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1') return true

  const root = String(import.meta.env.VITE_ROOT_DOMAIN || '')
    .toLowerCase()
    .trim()

  if (root) {
    if (host === root || host === `www.${root}`) return true
    if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -(root.length + 1))
      // Single-label tenant slug → CRM; anything else → marketing
      if (sub && !sub.includes('.') && sub !== 'www') return false
      return true
    }
    return false
  }

  // No env: www / short hosts / typical apex (a.b.c) → marketing
  const parts = host.split('.').filter(Boolean)
  if (parts.length <= 2) return true
  if (parts[0] === 'www') return true
  if (parts.length === 3) return true
  return false
}
