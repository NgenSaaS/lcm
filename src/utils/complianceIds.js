/** Client-side GSTIN / IEC checks (mirrors backend compliance_toolkit). */

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const IEC_RE = /^[0-9A-Z]{10}$/

export function gstinChecksumChar(body14) {
  let factor = 2
  let total = 0
  const s = String(body14 || '').toUpperCase()
  for (let i = s.length - 1; i >= 0; i--) {
    const code = GSTIN_CHARS.indexOf(s[i])
    if (code < 0) return ''
    const product = code * factor
    total += Math.floor(product / 36) + (product % 36)
    factor = factor === 2 ? 1 : 2
  }
  const check = (36 - (total % 36)) % 36
  return GSTIN_CHARS[check]
}

export function validateGstin(value) {
  const raw = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!raw) return { ok: true, empty: true, normalized: '', message: null }
  if (raw.length !== 15) return { ok: false, empty: false, normalized: raw, message: 'GSTIN must be 15 characters' }
  if (!GSTIN_RE.test(raw)) return { ok: false, empty: false, normalized: raw, message: 'GSTIN format is invalid' }
  const expected = gstinChecksumChar(raw.slice(0, 14))
  if (raw[14] !== expected) {
    return { ok: false, empty: false, normalized: raw, message: `GSTIN checksum mismatch (expected …${expected})` }
  }
  return { ok: true, empty: false, normalized: raw, message: null }
}

export function validateIec(value) {
  const raw = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!raw) return { ok: true, empty: true, normalized: '', message: null }
  if (!IEC_RE.test(raw)) {
    return { ok: false, empty: false, normalized: raw, message: 'IEC must be 10 alphanumeric characters' }
  }
  return { ok: true, empty: false, normalized: raw, message: null }
}
