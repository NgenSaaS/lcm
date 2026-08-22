import { MARKETING_BRAND_NAME } from '../config/marketingContact'
import { displayAppName } from '../services/appBranding'
import { isMarketingHost } from './marketingHost'

/**
 * Display name for apex/www marketing chrome.
 * Tenant hosts keep app branding / Logistics CRM fallback.
 * @param {string} [tenantOrStoreName]
 */
export function marketingBrandName(tenantOrStoreName) {
  if (isMarketingHost()) return MARKETING_BRAND_NAME
  return displayAppName({ applicationName: tenantOrStoreName || '' })
}
