export function formatNumber(n: number | null | undefined) {
  const v = Number(n) || 0
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(v)
}

export function formatMoney(n: number | null | undefined, currency = 'USD') {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 2,
    }).format(v)
  } catch {
    return formatNumber(v)
  }
}

export function formatCompact(n: number | null | undefined) {
  const v = Number(n) || 0
  if (Math.abs(v) >= 1_00_00_000) return `${(v / 1_00_00_000).toFixed(1)}Cr`
  if (Math.abs(v) >= 1_00_000) return `${(v / 1_00_000).toFixed(1)}L`
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`
  return formatNumber(v)
}

export function dash(value: unknown): string {
  const s = String(value ?? '').trim()
  return s || '—'
}
