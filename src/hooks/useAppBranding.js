import { useAppStore } from '../store/useAppStore'
import {
  displayAppName,
  normalizeAppBranding,
  resolveDocumentLogoUrl,
} from '../services/appBranding'

export function useAppBranding() {
  const appBranding = useAppStore((s) => s.appBranding)
  const normalized = normalizeAppBranding(appBranding)
  return {
    ...normalized,
    name: displayAppName(normalized),
    logoUrl: normalized.applicationLogoUrl,
    faviconUrl: normalized.faviconUrl,
    documentLogoUrl: resolveDocumentLogoUrl(normalized),
  }
}
