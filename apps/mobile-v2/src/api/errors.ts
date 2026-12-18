import { isConflictError } from './client'

export function apiErrorMessage(e: unknown, fallback = 'Request failed') {
  if (isConflictError(e)) {
    return typeof e.detail === 'string' && e.detail.trim() ? e.detail : 'This record changed on the server.'
  }
  const err = e as { response?: { data?: { detail?: unknown } }; message?: string }
  const d = err?.response?.data?.detail ?? err?.message
  return typeof d === 'string' && d.trim() ? d : fallback
}
