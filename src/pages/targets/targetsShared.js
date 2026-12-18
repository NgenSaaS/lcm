/** Helpers for the Targets page (UX-14). Inputs hold strings; '' means "no target". */

export function toInputValue(v) {
  return v == null ? '' : String(Math.round(Number(v) * 100) / 100)
}

function same(a, b) {
  const x = String(a ?? '').trim()
  const y = String(b ?? '').trim()
  if (x === '' || y === '') return x === y
  return Number(x) === Number(y)
}

/** Only the boxes that differ from what is saved, per row key ('team' or a user id). */
export function changedTargets(saved, draft) {
  const out = {}
  Object.entries(draft || {}).forEach(([row, metrics]) => {
    Object.entries(metrics || {}).forEach(([metric, value]) => {
      if (!same(saved?.[row]?.[metric], value)) {
        out[row] = { ...(out[row] || {}), [metric]: String(value ?? '').trim() }
      }
    })
  })
  return out
}

export function targetsChanged(saved, draft) {
  return Object.keys(changedTargets(saved, draft)).length > 0
}

/** Request body for PUT /api/targets with only the changed boxes. */
export function targetsSaveBody(month, saved, draft) {
  const changed = changedTargets(saved, draft)
  const body = { month, people: [] }
  Object.entries(changed).forEach(([row, targets]) => {
    if (row === 'team') body.team = targets
    else body.people.push({ userId: row, targets })
  })
  return body
}

/** Whole-number percentage of target reached (0 when there is no positive target). */
export function progressPct(actual, target) {
  const t = Number(target)
  if (!Number.isFinite(t) || t <= 0) return 0
  return Math.round(((Number(actual) || 0) / t) * 100)
}
