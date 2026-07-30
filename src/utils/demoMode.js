/**
 * True when Vite is started with VITE_DEMO_MODE=true (Playwright stakeholder recording).
 * Hides tour/NPS/FAB/banners and softens trial chrome for a clean reel.
 */
export function isDemoMode() {
  return String(import.meta.env.VITE_DEMO_MODE ?? '').toLowerCase() === 'true'
}
