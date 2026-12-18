import { MARKETING_BRAND_NAME } from '../config/marketingContact'
import { useAppBranding } from './useAppBranding'
import { isMarketingHost } from '../utils/marketingHost'
import { marketingBrandName } from '../utils/marketingBrand'

/**
 * Brand name for marketing layout / landing — forces NgenSaaS on apex.
 */
export function useMarketingBrand() {
  const branding = useAppBranding()
  const onMarketing = typeof window !== 'undefined' && isMarketingHost()
  const name = onMarketing ? MARKETING_BRAND_NAME : marketingBrandName(branding.name)
  return { ...branding, name, isMarketingHost: onMarketing }
}
