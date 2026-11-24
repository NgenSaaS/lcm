import { motion } from 'framer-motion'
import { splitAppNameForSidebar } from '../../services/appBranding'
import { LOGIN_FREIGHT_IMAGES } from '../../config/loginFreightImages'
import { BRAND_COLORS } from '../../config/brandAssets'
import { BrandLogoPair } from '../branding/AppBrandMark'
import { isMarketingHost } from '../../utils/marketingHost'

function ImageTile({ image, className = '' }) {
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <img
        src={image.src}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
        loading="lazy"
        decoding="async"
      />
      <div className="absolute inset-0 bg-slate-900/20" aria-hidden />
      <span aria-hidden className="login-hero-tile-label absolute bottom-3 left-3 border border-white/30 bg-slate-900/50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
        {image.label}
      </span>
    </div>
  )
}

function AppNameHeading({ appName, className = '' }) {
  const { line1, line2 } = splitAppNameForSidebar(appName)
  const showKitLogo = typeof window !== 'undefined' && isMarketingHost()
  if (showKitLogo) {
    return (
      <div className={className}>
        <BrandLogoPair
          surface="page"
          alt={appName || 'NgenSaaS'}
          className="h-12 w-auto max-w-[280px] border-0 object-contain outline-none shadow-none sm:h-14 xl:h-16"
        />
      </div>
    )
  }
  return (
    <h1
      className={`login-freight-hero-brand text-2xl font-bold leading-tight tracking-tight sm:text-3xl xl:text-4xl ${className}`}
    >
      <span className="text-[var(--color-va-brand-word-1)]">{line1}</span>
      {line2 ? <span className="text-[var(--color-va-brand-word-2)]"> {line2}</span> : null}
    </h1>
  )
}

/** Mobile: 2×2 freight grid with app name over the top. */
export function LoginFreightHeroMobile({ appName }) {
  return (
    <div className="relative shrink-0 lg:hidden">
      <div className="absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-slate-900/85 to-transparent px-4 pb-8 pt-4">
        <AppNameHeading appName={appName} />
      </div>
      <div className="grid grid-cols-2 grid-rows-2">
        {LOGIN_FREIGHT_IMAGES.map((img) => (
          <div key={img.mode} className="relative aspect-[4/3] overflow-hidden">
            <img src={img.src} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-[var(--lcm-primary,#1E90FF)]/35" aria-hidden />
            <span className="absolute bottom-1.5 left-2 text-[9px] font-bold uppercase tracking-wide text-white drop-shadow">
              {img.label}
            </span>
          </div>
        ))}
      </div>
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent to-[var(--lcm-primary,#1E90FF)]/40"
        aria-hidden
      />
    </div>
  )
}

/** Desktop: 2×2 collage — app name heading at top over images. */
export function LoginFreightHeroDesktop({ appName }) {
  return (
    <div className="login-hero relative hidden min-h-svh lg:block">
      <div className="absolute inset-0 grid grid-cols-2 grid-rows-2">
        {LOGIN_FREIGHT_IMAGES.map((img) => (
          <ImageTile key={img.mode} image={img} />
        ))}
      </div>

      <div
        className="login-hero-overlay absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(11,43,91,0.85) 0%, rgba(30,144,255,0.55) 28%, rgba(24,115,204,0.72) 55%, rgba(11,43,91,0.75) 100%)`,
        }}
        aria-hidden
      />

      <div className="relative flex h-full min-h-svh flex-col p-10 xl:p-14">
        <header className="relative z-10 shrink-0 pb-6">
          <AppNameHeading appName={appName} />
          <p className="mt-3 max-w-md text-sm font-medium leading-snug text-blue-100/95">
            Quote faster, ship smarter — enquiries to invoices in one workspace.
          </p>
        </header>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="relative z-10 flex flex-1 flex-col justify-center py-8"
        >
          <h2 className="max-w-lg text-2xl font-bold leading-tight text-white xl:text-3xl">
            Move cargo with clarity
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-blue-100/95">
            Enquiries, quotations, invoices, and shipment tracking — one workspace for multimodal
            freight forwarding.
          </p>
          <ul className="mt-8 grid max-w-lg grid-cols-2 gap-3 text-sm text-white/90">
            {LOGIN_FREIGHT_IMAGES.map((img) => (
              <li
                key={img.mode}
                className="flex items-center gap-2 border border-white/20 bg-white/10 px-3 py-2 backdrop-blur-sm"
              >
                <span
                  className="login-hero-bullet h-1.5 w-1.5 shrink-0"
                  style={{ background: BRAND_COLORS.danger }}
                  aria-hidden
                />
                {img.label}
              </li>
            ))}
          </ul>
        </motion.div>
      </div>
    </div>
  )
}
