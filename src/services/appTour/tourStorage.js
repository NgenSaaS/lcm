const STORAGE_KEY = 'logistics-crm-app-tour-completed'

function readMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* ignore quota */
  }
}

export function isTourCompletedForRole(role) {
  if (!role) return true
  return Boolean(readMap()[role])
}

export function markTourCompletedForRole(role) {
  if (!role) return
  const map = readMap()
  map[role] = true
  writeMap(map)
}

export function clearTourCompletedForRole(role) {
  if (!role) return
  const map = readMap()
  delete map[role]
  writeMap(map)
}

export const APP_TOUR_START_EVENT = 'crm-app-tour-start'

export function dispatchStartAppTour() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APP_TOUR_START_EVENT))
  }
}
