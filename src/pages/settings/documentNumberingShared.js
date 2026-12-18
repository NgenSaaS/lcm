import {
  CODE_MODULE_KEYS,
  defaultCodeConventions,
  formatBusinessCode,
  normalizeModuleConvention,
} from '../../services/businessCodeGenerator'

const FIELDS = ['prefix', 'suffix', 'digits', 'appendDate', 'datePattern', 'separator', 'timeZone', 'nextNumber']

/** Server payload `modules` → editable form (numbers as strings for inputs). */
export function formFromServer(modules) {
  const out = {}
  for (const key of CODE_MODULE_KEYS) {
    const m = modules?.[key] || {}
    out[key] = {
      prefix: String(m.prefix ?? ''),
      suffix: String(m.suffix ?? ''),
      digits: String(m.digits ?? 6),
      appendDate: m.appendDate !== false,
      datePattern: String(m.datePattern || 'MM/YYYY'),
      separator: String(m.separator ?? '-'),
      timeZone: String(m.timeZone || 'Asia/Kolkata'),
      nextNumber: String(m.nextNumber ?? 1),
    }
  }
  return out
}

/**
 * Formats kept in this browser before numbering moved to the server. For a document type the
 * workspace has not saved yet, offer the browser's format when it differs from the default, so an
 * admin who customised it does not lose it.
 * @returns {{ form: object, fromBrowser: string[] }}
 */
export function withBrowserFormats(form, modules, browserConventions) {
  const defaults = defaultCodeConventions()
  const next = { ...form }
  const fromBrowser = []
  for (const key of CODE_MODULE_KEYS) {
    if (modules?.[key]?.configured || !browserConventions?.[key]) continue
    const b = normalizeModuleConvention(browserConventions[key], key)
    const same = ['prefix', 'suffix', 'digits', 'appendDate', 'datePattern', 'separator'].every(
      (f) => b[f] === defaults[key][f],
    )
    if (same) continue
    next[key] = {
      ...next[key],
      prefix: b.prefix,
      suffix: b.suffix,
      digits: String(b.digits),
      appendDate: b.appendDate,
      datePattern: b.datePattern,
      separator: b.separator,
    }
    fromBrowser.push(key)
  }
  return { form: next, fromBrowser }
}

function toServerValue(field, v) {
  if (field === 'digits' || field === 'nextNumber') {
    const n = Number(String(v).trim())
    return Number.isFinite(n) ? n : String(v)
  }
  return v
}

/** Only the fields that differ from what the server holds: `{ modules: {...} }` or null. */
export function changedModules(form, server) {
  const base = formFromServer(server)
  const modules = {}
  for (const key of CODE_MODULE_KEYS) {
    const diff = {}
    for (const f of FIELDS) {
      if (String(form?.[key]?.[f]) !== String(base[key][f])) diff[f] = toServerValue(f, form[key][f])
    }
    if (Object.keys(diff).length) modules[key] = diff
  }
  return Object.keys(modules).length ? { modules } : null
}

/** Problems to show before sending (the server checks again). */
export function formErrors(form) {
  const errors = {}
  for (const key of CODE_MODULE_KEYS) {
    const m = form?.[key]
    if (!m) continue
    const digits = Number(m.digits)
    if (!Number.isInteger(digits) || digits < 1 || digits > 12) errors[`${key}.digits`] = 'Use 1 to 12 digits'
    const next = Number(m.nextNumber)
    if (!Number.isInteger(next) || next < 1) errors[`${key}.nextNumber`] = 'Use a whole number from 1'
    if (String(m.separator).length > 3) errors[`${key}.separator`] = 'Up to 3 characters'
    if (String(m.prefix).trim().length > 24) errors[`${key}.prefix`] = 'Up to 24 characters'
    if (String(m.suffix).trim().length > 24) errors[`${key}.suffix`] = 'Up to 24 characters'
  }
  return errors
}

/** What the next number will look like (today's date in this browser). */
export function previewFor(key, m) {
  const conv = { [key]: { ...m, digits: Number(m.digits) || 1 } }
  return formatBusinessCode(key, Number(m.nextNumber) || 1, conv)
}

const COMMON_ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Shanghai', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'UTC']

/** Time zones for the picker: the browser's full list when available, always including `current`. */
export function timeZoneOptions(current) {
  let all = []
  try {
    all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  } catch {
    all = []
  }
  const list = all.length ? all : COMMON_ZONES
  return [...new Set([current, ...COMMON_ZONES.filter((z) => list.includes(z) || z === 'UTC'), ...list])].filter(Boolean)
}
