/**
 * Client column for paginated list rows (API includes clientName; local mode uses store lookup).
 */
export function listClientLabel(row, resolveFromStore) {
  if (!row) return '—'
  const fromRow = row.clientName || row.clientCompanyName
  if (fromRow) return fromRow
  if (row.clientId && resolveFromStore) return resolveFromStore(row.clientId)
  return '—'
}
