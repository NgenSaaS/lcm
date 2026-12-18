/**
 * Client-side cascade preview for tenant modules (mirrors backend rules).
 * Server remains source of truth on submit.
 */

/** Path prefix → toggleable module code (always-on routes omit). */
export const PATH_MODULE_MAP = [
  { prefix: '/clients', module: 'clients' },
  { prefix: '/enquiries', module: 'enquiries' },
  { prefix: '/ingest', module: 'doc_ingest' },
  { prefix: '/automation', module: 'enquiries' },
  { prefix: '/quotations', module: 'quotations' },
  { prefix: '/invoices', module: 'invoices' },
  { prefix: '/shipments', module: 'shipments' },
  { prefix: '/customs', module: 'customs_partner' },
  { prefix: '/compliance', module: 'compliance_toolkit' },
  { prefix: '/reports', module: 'reports' },
  { prefix: '/import', module: 'bulk_import' },
  { prefix: '/email-templates', module: 'email_templates' },
  { prefix: '/portal', module: 'client_portal' },
]

export function moduleForPath(pathname) {
  const path = String(pathname || '')
  for (const row of PATH_MODULE_MAP) {
    if (path === row.prefix || path.startsWith(`${row.prefix}/`)) return row.module
  }
  return null
}

export function isModuleEnabled(enabledModules, code) {
  if (!code) return true
  // Empty / missing list → treat as all-on (legacy sessions before /me field).
  if (!Array.isArray(enabledModules) || enabledModules.length === 0) return true
  return enabledModules.includes(code)
}

export function defaultModulesMap(toggleable = [], enabled = true) {
  const out = {}
  for (const code of toggleable) out[code] = enabled
  return out
}

export function resolveModuleCascade(desired, catalogModules = [], explicit = null) {
  const toggleable = catalogModules.filter((m) => !m.alwaysOn).map((m) => m.code)
  const byCode = Object.fromEntries(catalogModules.map((m) => [m.code, m]))
  const state = {}
  for (const code of toggleable) {
    state[code] = Boolean(desired?.[code] ?? true)
  }

  const dependentsOf = (code, seen = new Set()) => {
    const out = []
    for (const m of catalogModules) {
      if ((m.dependsOn || []).includes(code) && !seen.has(m.code)) {
        seen.add(m.code)
        out.push(m.code, ...dependentsOf(m.code, seen))
      }
    }
    return out
  }

  const prerequisitesOf = (code, seen = new Set()) => {
    const out = []
    for (const p of byCode[code]?.dependsOn || []) {
      if (seen.has(p)) continue
      seen.add(p)
      out.push(p, ...prerequisitesOf(p, seen))
    }
    return out
  }

  const source = explicit || desired || {}
  // Only keys in `source` drive cascade (matches backend explicit=).
  const explicitOn = new Set(
    Object.entries(source)
      .filter(([code, on]) => on && toggleable.includes(code))
      .map(([code]) => code),
  )
  const explicitOff = new Set(
    Object.entries(source)
      .filter(([code, on]) => !on && toggleable.includes(code))
      .map(([code]) => code),
  )

  const mustOn = new Set(explicitOn)
  for (const code of [...explicitOn]) {
    for (const p of prerequisitesOf(code)) mustOn.add(p)
  }
  const mustOff = new Set(explicitOff)
  for (const code of [...explicitOff]) {
    for (const d of dependentsOf(code)) mustOff.add(d)
  }

  for (const code of toggleable) {
    if (mustOn.has(code)) state[code] = true
    else if (mustOff.has(code)) state[code] = false
  }
  return state
}

export function cascadeHint(code, enabled, catalogModules = []) {
  const byCode = Object.fromEntries(catalogModules.map((m) => [m.code, m]))
  if (enabled) {
    const prereqs = []
    const stack = [...(byCode[code]?.dependsOn || [])]
    const seen = new Set()
    while (stack.length) {
      const cur = stack.pop()
      if (seen.has(cur)) continue
      seen.add(cur)
      prereqs.push(byCode[cur]?.label || cur)
      stack.push(...(byCode[cur]?.dependsOn || []))
    }
    return prereqs.length
      ? `Enabling also turns on: ${prereqs.join(', ')}. Existing data stays available.`
      : 'Existing data stays available when re-enabled.'
  }
  const deps = []
  const stack = catalogModules.filter((m) => (m.dependsOn || []).includes(code)).map((m) => m.code)
  const seen = new Set()
  while (stack.length) {
    const cur = stack.pop()
    if (seen.has(cur)) continue
    seen.add(cur)
    deps.push(byCode[cur]?.label || cur)
    stack.push(
      ...catalogModules.filter((m) => (m.dependsOn || []).includes(cur)).map((m) => m.code),
    )
  }
  return deps.length
    ? `Disabling also turns off: ${deps.join(', ')}. Existing data is kept.`
    : 'Existing data is kept and will return if re-enabled.'
}
