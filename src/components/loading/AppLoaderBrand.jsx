import { useMarketingBrand } from '../../hooks/useMarketingBrand'
import { splitAppNameForSidebar } from '../../services/appBranding'
import { BRAND_ICON, defaultBrandLogoUrl } from '../../config/brandAssets'
import { isMarketingHost } from '../../utils/marketingHost'

/** Centered logo / monogram + split app name for the global request loader. */
export function AppLoaderBrand() {
  const { name, logoUrl, faviconUrl } = useMarketingBrand()
  const { line1, line2 } = splitAppNameForSidebar(name)
  const initial = (name || 'N').trim().charAt(0).toUpperCase() || 'N'
  const marketing = typeof window !== 'undefined' && isMarketingHost()
  const effectiveLogo = logoUrl || (marketing ? defaultBrandLogoUrl() : '')
  const faviconSrc = faviconUrl || (marketing ? BRAND_ICON : '')

  const logoNode = effectiveLogo ? (
    <img src={effectiveLogo} alt="" className="app-request-loader__logo-img" />
  ) : faviconSrc ? (
    <div className="app-request-loader__monogram">
      <img
        src={faviconSrc}
        alt=""
        className="app-request-loader__favicon"
        width={44}
        height={44}
        onError={(e) => {
          const el = e.currentTarget
          el.style.display = 'none'
          const letter = el.parentElement?.querySelector('.app-request-loader__monogram-letter')
          if (letter) letter.style.display = 'flex'
        }}
      />
      <span className="app-request-loader__monogram-letter" style={{ display: 'none' }}>
        {initial}
      </span>
    </div>
  ) : (
    <div className="app-request-loader__monogram">
      <span className="app-request-loader__monogram-letter" style={{ display: 'flex' }}>
        {initial}
      </span>
    </div>
  )

  return (
    <div className="app-request-loader__brand" aria-hidden>
      <div className="app-request-loader__logo-ring">{logoNode}</div>
      <p className="app-request-loader__name">
        <span className="text-[var(--color-va-brand-word-1)]">{line1}</span>
        {line2 ? (
          <>
            {' '}
            <span className="text-[var(--color-va-brand-word-2)]">{line2}</span>
          </>
        ) : null}
      </p>
    </div>
  )
}
