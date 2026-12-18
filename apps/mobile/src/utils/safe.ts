/** Guard API payloads so render never calls `.map` on a non-array (force-close). */

export function asArray<T = unknown>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : []
}

export function finiteNum(raw: unknown): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export type LinePoint = { value: number; label: string }

export function sanitizeLineData(raw: unknown): LinePoint[] {
  return asArray<Record<string, unknown>>(raw)
    .map((r) => ({
      value: finiteNum(r.value ?? r.collected ?? r.revenue ?? r.billed ?? r.amount),
      label: String(r.label ?? r.name ?? r.month ?? r.key ?? ''),
    }))
    .filter((p) => Number.isFinite(p.value))
}

export type BarPoint = { value: number; label: string; frontColor: string }

export function funnelToBars(raw: unknown, color: string): BarPoint[] {
  if (Array.isArray(raw)) {
    return asArray<Record<string, unknown>>(raw).map((r, i) => ({
      value: finiteNum(r.count ?? r.value ?? r.amount),
      label: String(r.name ?? r.stage ?? r.label ?? `S${i + 1}`),
      frontColor: color,
    }))
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    return [
      { label: 'Enquiries', value: finiteNum(o.enquiries), frontColor: color },
      { label: 'Quoted', value: finiteNum(o.enquiriesWithQuote ?? o.quotedEnquiries), frontColor: color },
      { label: 'Quotations', value: finiteNum(o.quotations), frontColor: color },
      { label: 'Invoices', value: finiteNum(o.invoices), frontColor: color },
    ]
  }
  return []
}

export type PieSlice = { value: number; color: string; text: string }

export function sanitizePieData(
  raw: unknown,
  palette: string[],
): PieSlice[] {
  const slices = asArray<Record<string, unknown>>(raw)
    .map((r, i) => ({
      value: finiteNum(r.amount ?? r.value ?? r.count),
      color: palette[i % palette.length],
      text: String(r.bucket ?? r.name ?? r.label ?? ''),
    }))
    .filter((s) => s.value > 0)
  const total = slices.reduce((sum, s) => sum + s.value, 0)
  return total > 0 ? slices : []
}

export function statusToBars(raw: unknown, color: string): BarPoint[] {
  return asArray<Record<string, unknown>>(raw).map((r, i) => ({
    value: finiteNum(r.count ?? r.value ?? r.amount),
    label: String(r.name ?? r.label ?? `S${i + 1}`),
    frontColor: color,
  }))
}

export type ReportsKpis = {
  newClients: number
  enquiries: number
  quotations: number
  invoices: number
  pipelineValue: number
  quotedValue: number
  collected: number
  outstanding: number
  conversionRate: number
}

export function normalizeReportsKpis(raw: unknown): ReportsKpis {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    newClients: finiteNum(r.newClients ?? r.new_clients),
    enquiries: finiteNum(r.enquiries),
    quotations: finiteNum(r.quotations),
    invoices: finiteNum(r.invoices),
    pipelineValue: finiteNum(r.pipelineValue ?? r.pipeline_value),
    quotedValue: finiteNum(r.quotedValue ?? r.quoted_value),
    collected: finiteNum(r.collected),
    outstanding: finiteNum(r.outstanding),
    conversionRate: finiteNum(r.conversionRate ?? r.conversion_rate),
  }
}
