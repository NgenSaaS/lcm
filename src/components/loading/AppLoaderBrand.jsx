import { useAppBranding } from '../../hooks/useAppBranding'
import { splitAppNameForSidebar } from '../../services/appBranding'

const DEFAULT_FAVICON = '/favicon.svg'

/** Centered logo / monogram + split app name for the global request loader. */
export function AppLoaderBrand() {
  const { name, logoUrl, faviconUrl } = useAppBranding()
  const { line1, line2 } = splitAppNameForSidebar(name)
  const initial = (name || 'L').trim().charAt(0).toUpperCase() || 'L'
  const faviconSrc = faviconUrl || DEFAULT_FAVICON

  const logoNode = logoUrl ? (
    <img src={logoUrl} alt="" className="app-request-loader__logo-img" />
  ) : (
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
