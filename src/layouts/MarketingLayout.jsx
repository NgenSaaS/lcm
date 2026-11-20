import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { FaIcon } from '../components/ui/FaIcon'
import { MarketingBrandingSync } from '../components/marketing/MarketingBrandingSync'
import { MarketingCookieConsent } from '../components/marketing/MarketingCookieConsent'
import { MarketingScrollProgress } from '../components/marketing/MarketingScrollProgress'
import { MARKETING_CONTACT } from '../config/marketingContact'
import { MARKETING_CTA_PRIMARY, MARKETING_CTA_CONTACT } from '../config/marketingCopy'
import { useMarketingBrand } from '../hooks/useMarketingBrand'
import { trackCtaClick, trackLoginClick } from '../utils/marketingAnalytics'
import { retainMarketingSurface } from '../theme/applyTheme'

// Thin, self-hosted Inter Tight for the whole marketing site. Set inline: the theme engine also
// writes --font-lcm-sans, so a variable-based class would be overwritten.
const MARKETING_FONT = { fontFamily: "'Inter Tight Variable', 'Inter Tight', system-ui, sans-serif" }

const NAV = [
  { href: '/#capture', label: 'Lead capture' },
  { href: '/#workflow', label: 'Workflow' },
  { href: '/#security', label: 'Security' },
  { href: '/#pricing', label: 'Pricing' },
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
    <div style={MARKETING_FONT} className="min-h-screen bg-white font-light text-[var(--lcm-navy,#0B2B5B)]">
      <MarketingBrandingSync />
      {/* Brand bar = scroll progress: red fills the first half of the page, blue the second. */}
      <MarketingScrollProgress />

      <header
        className={`z-40 transition-[background-color,border-color] duration-300 ease-out ${
          transparentHeader ? 'fixed inset-x-0 top-[3px]' : 'sticky top-[3px]'
        } ${
          solid
            ? 'border-b border-[#DCE4EF] bg-white/95 backdrop-blur-md'
            : 'border-b border-transparent bg-transparent'
        }`}
      >
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <Link
            to="/"
            className={`min-w-0 shrink ${overHero ? '[&_p]:!text-white' : ''}`}
            onClick={() => setMenuOpen(false)}
          >
            <AppBrandMark size="portal" showName className="!gap-2" />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 text-[15px] md:flex lg:gap-3">
            {NAV.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className={`px-2 py-2 font-normal transition-colors ${
                  overHero
                    ? 'text-white/90 hover:text-white'
                    : 'text-[var(--lcm-navy,#0B2B5B)] hover:text-[var(--lcm-primary,#1E90FF)]'
                }`}
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/login"
              onClick={() => trackLoginClick('nav')}
              className={`ml-2 border px-4 py-2.5 font-medium transition-colors ${
                overHero
                  ? 'border-white/60 text-white hover:bg-white/10'
                  : 'border-[var(--lcm-navy,#0B2B5B)] text-[var(--lcm-navy,#0B2B5B)] hover:bg-[#F2F6FB]'
              }`}
            >
              Sign in
            </Link>
            <Link
              to="/request-demo"
              className="bg-[var(--lcm-primary,#1E90FF)] px-4 py-2 text-[19px] font-semibold text-white hover:bg-[var(--lcm-primary-hover,#1873CC)]"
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

      <footer className="bg-[var(--lcm-navy,#0B2B5B)] text-white">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-4 py-14 sm:grid-cols-3 sm:px-8">
          <div>
            <div className="[&_p]:!text-white">
              <AppBrandMark size="portal" showName />
            </div>
            <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-[#C9D8EE]">
              Freight sales workspace — enquiry to invoice to client portal. Not a customs/WMS suite.
            </p>
            <p className="mt-4 text-xs uppercase tracking-[0.14em] text-[#C9D8EE]">
              {MARKETING_CONTACT.company} · A Custom Built Logistics Specific Multitenant CRM
            </p>
            <p className="mt-3 text-sm text-[#C9D8EE]">
              © {year} {MARKETING_CONTACT.company}
            </p>
          </div>
          <div className="text-[15px]">
            <div className="text-xs font-medium uppercase tracking-[0.18em] text-[#9CCBFF]">Contact</div>
            <p className="mt-4">{brandName}</p>
            <a className="mt-1 block text-white underline-offset-4 hover:underline" href={`mailto:${MARKETING_CONTACT.email}`}>
              {MARKETING_CONTACT.email}
            </a>
            <p className="mt-1 text-[#C9D8EE]">{MARKETING_CONTACT.address}</p>
            <Link to="/contact" className="mt-4 inline-block font-medium text-white underline-offset-4 hover:underline">
              Contact form
            </Link>
          </div>
          <div className="text-[15px]">
            <div className="text-xs font-medium uppercase tracking-[0.18em] text-[#9CCBFF]">Legal</div>
            <div className="mt-4 flex flex-col gap-2">
              <Link to="/privacy" className="font-medium text-white underline-offset-4 hover:underline">
                Privacy Policy
              </Link>
              <Link to="/terms" className="font-medium text-white underline-offset-4 hover:underline">
                Terms of Use
              </Link>
            </div>
            <p className="mt-5 text-sm text-[#C9D8EE]">
              Demo and contact submissions are reviewed manually. Do not send secrets via public forms.
            </p>
          </div>
        </div>
      </footer>

      <MarketingCookieConsent />
    </div>
  )
}
