import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { isMarketingHost } from '../../utils/marketingHost'
import {
  getCookieConsent,
  loadMarketingAnalytics,
  setCookieConsent,
} from '../../utils/marketingAnalytics'

/**
 * First-party cookie banner — analytics cookies only after Accept.
 * Apex / marketing host only.
 */
export function MarketingCookieConsent() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !isMarketingHost()) return
    const consent = getCookieConsent()
    if (consent === 'accepted') {
      loadMarketingAnalytics()
      return
    }
    if (consent === null) setVisible(true)
  }, [])

  if (!visible) return null

  function accept() {
    setCookieConsent('accepted')
    setVisible(false)
  }

  function reject() {
    setCookieConsent('rejected')
    setVisible(false)
  }

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-[var(--lcm-border,#e2e8f0)] bg-white p-4 shadow-[0_-8px_30px_-12px_rgba(15,23,42,0.25)] sm:p-5"
      role="dialog"
      aria-label="Cookie consent"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
          We use optional analytics cookies to understand how visitors use this site. Essential
          cookies keep the site working. See our{' '}
          <Link to="/privacy" className="font-semibold text-[var(--lcm-primary,#1E90FF)] underline">
            Privacy Policy
          </Link>
          .
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={reject}
            className="border border-[var(--lcm-border,#e2e8f0)] bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={accept}
            className="bg-[var(--lcm-primary,#1E90FF)] px-4 py-2.5 text-sm font-bold text-white hover:bg-[var(--lcm-primary-hover,#1873CC)]"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  )
}
