/** Guard API payloads so render never calls `.map` on a non-array (force-close). */

export function asArray<T = unknown>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : []
}

export function finiteNum(raw: unknown): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export function str(raw: unknown, fallback = ''): string {
  if (raw == null) return fallback
  const s = String(raw).trim()
  return s || fallback
}

export function recordId(raw: Record<string, unknown> | null | undefined): string {
  if (!raw) return ''
  return str(raw.id ?? raw._id)
}
