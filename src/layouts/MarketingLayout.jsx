import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { FaIcon } from '../components/ui/FaIcon'
import { MarketingBrandingSync } from '../components/marketing/MarketingBrandingSync'
import { MarketingCookieConsent } from '../components/marketing/MarketingCookieConsent'
import { MARKETING_CONTACT } from '../config/marketingContact'
import { MARKETING_CTA_PRIMARY, MARKETING_CTA_CONTACT } from '../config/marketingCopy'
import { useMarketingBrand } from '../hooks/useMarketingBrand'
import { trackCtaClick, trackLoginClick } from '../utils/marketingAnalytics'
import { retainMarketingSurface } from '../theme/applyTheme'

const font = "font-[family-name:var(--font-lcm-sans,'Poppins',system-ui,sans-serif)]"

const NAV = [
  { href: '/#features', label: 'Capabilities' },
  { href: '/#workspace', label: 'Product' },
  { href: '/#security', label: 'Security' },
  { href: '/#pricing', label: 'Pricing' },
  { href: '/#resources', label: 'Resources' },
  { href: '/#faq', label: 'FAQ' },
  { href: '/#contact', label: 'Contact' },
]

/**
 * Shared marketing chrome — Fexo-dense header + legal footer.
 * @param {{ children: import('react').ReactNode, transparentHeader?: boolean }} props
 * `transparentHeader` — landing overlay: clear at top, solid after scroll.
 */
export function MarketingLayout({ children, transparentHeader = false }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { name: brandName } = useMarketingBrand()
  const year = new Date().getFullYear()

  // Marketing pages always use their own light look, whatever app theme is saved in this browser.
  useEffect(() => retainMarketingSurface(), [])

  useEffect(() => {
    if (!transparentHeader) return
    const onScroll = () => setScrolled(window.scrollY > 20)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [transparentHeader])

  const solid = !transparentHeader || scrolled || menuOpen
  const overHero = transparentHeader && !solid

  return (
    <div
      className={`${font} min-h-screen bg-[var(--lcm-bg,#f8fafc)] text-[var(--lcm-text,#0f172a)]`}
    >
      <MarketingBrandingSync />
      {!transparentHeader ? (
        <div className="flex h-1.5 w-full" aria-hidden>
          <div className="h-full w-1/2 bg-[var(--lcm-danger,#dc2626)]" />
          <div className="h-full w-1/2 bg-[var(--lcm-primary,#2563eb)]" />
        </div>
      ) : null}

      <header
        className={`z-40 transition-[background-color,border-color,box-shadow] duration-300 ease-out ${
          transparentHeader ? 'fixed inset-x-0 top-0' : 'sticky top-0'
        } ${
          solid
            ? 'border-b border-[var(--lcm-border,#e2e8f0)] bg-white/95 shadow-sm backdrop-blur-md'
            : 'border-b border-transparent bg-transparent'
        }`}
      >
        {transparentHeader ? (
          <div className="flex h-1.5 w-full" aria-hidden>
            <div className="h-full w-1/2 bg-[var(--lcm-danger,#dc2626)]" />
            <div className="h-full w-1/2 bg-[var(--lcm-primary,#2563eb)]" />
          </div>
        ) : null}

        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <Link
            to="/"
            className={`min-w-0 shrink ${overHero ? '[&_p]:!text-white' : ''}`}
            onClick={() => setMenuOpen(false)}
          >
            <AppBrandMark size="portal" showName className="!gap-2" />
          </Link>

          <nav className="hidden items-center gap-1 text-sm md:flex lg:gap-2">
            {NAV.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className={`px-2.5 py-2 font-medium transition-colors lg:px-3 ${
                  overHero
                    ? 'text-white/90 hover:text-white'
                    : 'text-slate-600 hover:text-[var(--lcm-primary,#2563eb)]'
                }`}
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/login"
              onClick={() => trackLoginClick('nav')}
              className={`ml-1 border px-3 py-2 font-semibold transition-colors ${
                overHero
                  ? 'border-white/45 bg-transparent text-white hover:border-white hover:bg-white/10'
                  : 'border-[var(--lcm-border,#e2e8f0)] bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              Sign in
            </Link>
            <Link
              to="/request-demo"
              className="bg-[var(--lcm-primary,#2563eb)] px-3 py-2 font-bold text-white hover:bg-[var(--lcm-primary-hover,#1d4ed8)]"
              onClick={() => trackCtaClick(MARKETING_CTA_PRIMARY, 'nav')}
            >
              {MARKETING_CTA_PRIMARY}
            </Link>
          </nav>

          <button
            type="button"
            className={`inline-flex h-10 w-10 items-center justify-center border transition-colors md:hidden ${
              overHero
                ? 'border-white/45 text-white hover:bg-white/10'
                : 'border-[var(--lcm-border,#e2e8f0)] text-slate-800'
            }`}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <FaIcon icon={menuOpen ? 'xmark' : 'bars'} />
          </button>
        </div>

        {menuOpen ? (
          <div className="border-t border-[var(--lcm-border,#e2e8f0)] bg-white px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-1 text-sm">
              {NAV.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="px-1 py-2 font-medium text-slate-800"
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </a>
              ))}
              <Link
                to="/login"
                className="mt-1 border border-[var(--lcm-border,#e2e8f0)] px-3 py-2 text-center font-semibold"
                onClick={() => {
                  trackLoginClick('nav_mobile')
                  setMenuOpen(false)
                }}
              >
                Sign in
              </Link>
              <Link
                to="/request-demo"
                className="bg-[var(--lcm-primary,#2563eb)] px-3 py-2 text-center font-bold text-white"
                onClick={() => {
                  trackCtaClick(MARKETING_CTA_PRIMARY, 'nav_mobile')
                  setMenuOpen(false)
                }}
              >
                {MARKETING_CTA_PRIMARY}
              </Link>
            </nav>
          </div>
        ) : null}
      </header>

      <main>{children}</main>

      <footer className="border-t border-[var(--lcm-border,#e2e8f0)] bg-slate-950 text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-3 sm:px-8">
          <div>
            <AppBrandMark size="portal" showName />
            <p className="mt-3 max-w-xs text-sm text-slate-400">
              Freight sales workspace — enquiry to invoice to client portal. Not a customs/WMS suite.
            </p>
            <p className="mt-2 text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
              {MARKETING_CONTACT.company} · A Custom Built Logistics Specific Multitenant CRM
            </p>
            <p className="mt-3 text-xs text-slate-500">
              © {year} {MARKETING_CONTACT.company}
            </p>
          </div>
          <div className="text-sm">
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--lcm-primary,#60a5fa)]">
              Contact
            </div>
            <p className="mt-3 text-white">{brandName}</p>
            <a
              className="mt-1 block text-[var(--lcm-primary,#60a5fa)] hover:underline"
              href={`mailto:${MARKETING_CONTACT.email}`}
            >
              {MARKETING_CONTACT.email}
            </a>
            <p className="mt-1">{MARKETING_CONTACT.address}</p>
            <Link
              to="/contact"
              className="mt-3 inline-block font-semibold text-white hover:text-[var(--lcm-danger,#f87171)]"
            >
              Contact form
            </Link>
          </div>
          <div className="text-sm">
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--lcm-danger,#f87171)]">
              Legal
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <Link to="/privacy" className="font-semibold text-white hover:text-blue-300">
                Privacy Policy
              </Link>
              <Link to="/terms" className="font-semibold text-white hover:text-blue-300">
                Terms of Use
              </Link>
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Demo and contact submissions are reviewed manually. Do not send secrets via public
              forms.
            </p>
          </div>
        </div>
      </footer>

      <MarketingCookieConsent />
    </div>
  )
}
