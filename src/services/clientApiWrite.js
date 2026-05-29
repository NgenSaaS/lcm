/**
 * Map a client form/store record to strict POST/PUT body (`ClientWrite`).
 * Strips read-only fields (timestamps, portal hints) the API rejects.
 */

const CLIENT_WRITE_KEYS = new Set([
  'id',
  'clientName',
  'companyName',
  'logoUrl',
  'logoAlt',
  'email',
  'phone',
  'alternatePhone',
  'address',
  'city',
  'state',
  'country',
  'gstTaxId',
  'industry',
  'contactPersonName',
  'contactPersonRole',
  'contactPersonEmail',
  'notes',
  'status',
])

export function clientToApiWrite(src) {
  const out = {}
  for (const key of CLIENT_WRITE_KEYS) {
    if (src[key] !== undefined) out[key] = src[key]
  }
  return out
}
