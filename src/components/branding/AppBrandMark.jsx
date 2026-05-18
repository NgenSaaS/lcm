import { useAppBranding } from '../../hooks/useAppBranding'
import { getSidebarInitials, splitAppNameForSidebar } from '../../services/appBranding'

const DEFAULT_FAVICON = '/favicon.svg'

/**
 * @param {{ size?: 'sidebar' | 'login' | 'portal' | 'compact', showName?: boolean, className?: string }} props
 */
export function AppBrandMark({ size = 'sidebar', showName = true, className = '' }) {
  const { name, logoUrl, faviconUrl } = useAppBranding()
  const { line1, line2 } = splitAppNameForSidebar(name)
  const { initial1, initial2 } = getSidebarInitials(name)

  const imgClass =
    size === 'login'
      ? 'h-14 w-auto max-w-[200px] object-contain'
      : size === 'portal'
        ? 'h-8 w-auto max-w-[120px] object-contain'
        : 'h-10 w-auto max-w-[140px] object-contain'

  const monogramClass =
    'flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--color-va-sidebar-border)] bg-[var(--color-va-blue)] text-lg font-bold text-white shadow-sm'

  const initial = (name || 'L').trim().charAt(0).toUpperCase() || 'L'

  const fullLogoNode = logoUrl ? (
    <img src={logoUrl} alt="" className={imgClass} />
  ) : (
    <div className={monogramClass} aria-hidden>
      {initial}
    </div>
  )

  if (size === 'compact') {
    const faviconSrc = faviconUrl || DEFAULT_FAVICON
    return (
      <div className={`flex flex-col items-center gap-1.5 text-center ${className}`} aria-label={name}>
        <img
          src={faviconSrc}
          alt=""
          className="h-8 w-8 shrink-0 object-contain"
          width={32}
          height={32}
          onError={(e) => {
            const el = e.currentTarget
            if (el.src.includes('favicon.svg')) return
            el.onerror = null
            el.src = DEFAULT_FAVICON
          }}
        />
        <p className="whitespace-nowrap text-sm font-bold leading-none tracking-tight">
          <span className="text-[var(--color-va-brand-word-1)]">{initial1}</span>
          <span className="text-[var(--color-va-brand-word-2)]">{initial2}</span>
        </p>
      </div>
    )
  }

  if (size === 'sidebar' && showName) {
    return (
      <div className={`flex min-w-0 flex-1 flex-col items-center gap-2 text-center ${className}`}>
        <div className="flex w-full justify-center">{fullLogoNode}</div>
        <p className="w-full whitespace-nowrap text-center text-base font-bold leading-tight tracking-tight">
          <span className="text-[var(--color-va-brand-word-1)]">{line1}</span>
          {line2 ? <span className="text-[var(--color-va-brand-word-2)]"> {line2}</span> : null}
        </p>
      </div>
    )
  }

  const nameClass =
    size === 'login'
      ? 'text-xl font-bold leading-tight text-slate-900 dark:text-slate-100'
      : 'text-base font-bold leading-tight text-slate-900 dark:text-slate-100 truncate max-w-[160px]'

  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      {fullLogoNode}
      {showName ? <p className={nameClass}>{name}</p> : null}
    </div>
  )
}
