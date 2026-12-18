/**
 * True when Vite is started with VITE_DEMO_MODE=true (Playwright stakeholder recording).
 * Hides tour/NPS/FAB/banners and softens trial chrome for a clean reel.
 */
export function isDemoMode() {
  return String(import.meta.env.VITE_DEMO_MODE ?? '').toLowerCase() === 'true'
}

/**
 * Soft-hide 501 stub CTAs (billing checkout, public signup, CargoAi book, email-template writes).
 * Set VITE_STAGING_SOFT_HIDE=true on focus-group / alpha prod web builds.
 */
export function isStagingSoftHide() {
  if (isDemoMode()) return true
  return String(import.meta.env.VITE_STAGING_SOFT_HIDE ?? '').toLowerCase() === 'true'
}
