import { useMarketingBrand } from '../../hooks/useMarketingBrand'
import { getSidebarInitials, splitAppNameForSidebar } from '../../services/appBranding'
import {
  BRAND_FAVICON,
  BRAND_LOGO_HEADER,
  defaultBrandLogoUrl,
} from '../../config/brandAssets'
import { isMarketingHost } from '../../utils/marketingHost'

/**
 * Apex logo in both variants; `.app-brand-logo` rules in index.css show one.
 * @param {{ surface: 'sidebar' | 'page', className?: string, alt?: string }} props
 */
export function BrandLogoPair({ surface, className = '', alt = '' }) {
  return (
    <>
      <img src={defaultBrandLogoUrl()} alt={alt} data-logo-tone="light" data-logo-surface={surface} className={`app-brand-logo ${className}`} />
      <img src={defaultBrandLogoUrl({ onDark: true })} alt={alt} data-logo-tone="dark" data-logo-surface={surface} className={`app-brand-logo ${className}`} />
    </>
  )
}

/**
 * @param {{ size?: 'sidebar' | 'login' | 'loginCorner' | 'loginPanel' | 'portal' | 'compact', showName?: boolean, className?: string }} props
 */
export function AppBrandMark({ size = 'sidebar', showName = true, className = '' }) {
  const { name, logoUrl, faviconUrl, isMarketingHost: onMarketing } = useMarketingBrand()
  const { line1, line2 } = splitAppNameForSidebar(name)
  const { initial1, initial2 } = getSidebarInitials(name)

  const imgClass =
    size === 'login' || size === 'loginPanel'
      ? 'h-14 w-auto max-w-[220px] object-contain'
      : size === 'loginCorner'
        ? 'h-11 w-auto max-w-[180px] object-contain'
        : size === 'portal'
          ? 'h-8 w-auto max-w-[120px] object-contain'
          : 'h-10 w-auto max-w-[140px] object-contain'

  const monogramClass =
    size === 'loginCorner'
      ? 'flex h-11 w-11 shrink-0 items-center justify-center border border-slate-200 bg-[var(--color-va-blue)] text-lg font-bold text-white shadow-sm dark:border-slate-600'
      : 'app-brand-monogram flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--color-va-sidebar-border)] bg-[var(--color-va-blue)] text-lg font-bold text-white shadow-sm'

  const initial = (name || 'N').trim().charAt(0).toUpperCase() || 'N'
  const marketing = onMarketing || (typeof window !== 'undefined' && isMarketingHost())
  // Apex marketing chrome always uses the clean kit mark (ignore DB logos that may be old kit boards).
  const effectiveLogo = marketing
    ? defaultBrandLogoUrl({ onDark: false })
    : logoUrl || ''

  // Apex host: carry both logo variants and let CSS pick the one that reads on the
  // surface behind it — sidebar tone in the sidebar, colour mode everywhere else.
  const toneAware = marketing
  const surface = size === 'sidebar' ? 'sidebar' : 'page'
  const fullLogoNode = toneAware ? (
    <BrandLogoPair surface={surface} className={`${imgClass} border-0 outline-none shadow-none`} />
  ) : effectiveLogo ? (
    <img src={effectiveLogo} alt="" className={`${imgClass} border-0 outline-none shadow-none`} />
  ) : (
    <div className={monogramClass} aria-hidden>
      {initial}
    </div>
  )

  if (size === 'compact') {
    const faviconSrc = faviconUrl || (marketing ? BRAND_FAVICON : '')
    return (
      <div className={`flex flex-col items-center gap-1.5 text-center ${className}`} role="img" aria-label={name}>
        {faviconSrc ? (
          <img
            src={faviconSrc}
            alt=""
            className="h-8 w-8 shrink-0 object-contain"
            width={32}
            height={32}
            onError={(e) => {
              const el = e.currentTarget
              if (!marketing || el.src.includes('favicon-32')) {
                el.style.display = 'none'
                return
              }
              el.onerror = null
              el.src = BRAND_FAVICON
            }}
          />
        ) : (
          <div className={monogramClass} aria-hidden>
            {initial}
          </div>
        )}
        <p className="whitespace-nowrap text-sm font-bold leading-none tracking-tight">
          <span className="text-[var(--color-va-brand-word-1)]">{initial1}</span>
          <span className="text-[var(--color-va-brand-word-2)]">{initial2}</span>
        </p>
      </div>
    )
  }

  if (size === 'loginCorner' || (size === 'login' && !showName)) {
    return (
      <div className={className} role="img" aria-label={name}>
        {fullLogoNode}
      </div>
    )
  }

  if ((size === 'sidebar' || size === 'loginPanel') && showName) {
    const centered = size === 'sidebar'
    // Marketing chrome: logo already includes wordmark — avoid duplicating name.
    const showTextName = !(marketing && effectiveLogo)
    return (
      <div
        className={`flex min-w-0 flex-col gap-3 ${centered ? 'flex-1 items-center text-center' : 'items-start text-left'} ${className}`}
        role="img" aria-label={name}
      >
        <div className={`flex w-full ${centered ? 'justify-center' : 'justify-start'}`}>{fullLogoNode}</div>
        {showTextName ? (
          <p
            className={`w-full font-bold leading-tight tracking-tight ${centered ? 'whitespace-nowrap text-center text-base' : 'text-xl sm:text-2xl'}`}
          >
            <span className="text-[var(--color-va-brand-word-1)]">{line1}</span>
            {line2 ? <span className="text-[var(--color-va-brand-word-2)]"> {line2}</span> : null}
          </p>
        ) : null}
      </div>
    )
  }

  const nameClass =
    size === 'login'
      ? 'text-xl font-bold leading-tight text-slate-900 dark:text-slate-100'
      : 'text-base font-bold leading-tight text-slate-900 dark:text-slate-100 truncate max-w-[160px]'

  const showInlineName = showName && !(marketing && effectiveLogo === BRAND_LOGO_HEADER)

  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      {fullLogoNode}
      {showInlineName ? <p className={nameClass}>{name}</p> : null}
    </div>
  )
}
