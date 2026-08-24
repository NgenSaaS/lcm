/**
 * Apex marketing analytics — GA4 only after cookie consent.
 * Env: VITE_GA_MEASUREMENT_ID=G-XXXXXXXX
 * Deploy note: allow www.googletagmanager.com / www.google-analytics.com in CSP if headers are strict.
 */

import { isMarketingHost } from './marketingHost'

export const COOKIE_CONSENT_KEY = 'ngensaas_cookie_consent'

/** @returns {'accepted' | 'rejected' | null} */
export function getCookieConsent() {
  if (typeof window === 'undefined') return null
  try {
    const v = localStorage.getItem(COOKIE_CONSENT_KEY)
    if (v === 'accepted' || v === 'rejected') return v
  } catch {
    /* ignore */
  }
  return null
}

/** @param {'accepted' | 'rejected'} value */
export function setCookieConsent(value) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, value)
  } catch {
    /* ignore */
  }
  if (value === 'accepted') {
    loadMarketingAnalytics()
  }
}

function measurementId() {
  return String(import.meta.env.VITE_GA_MEASUREMENT_ID || '')
    .trim()
}

let injected = false

/** Inject GA4 gtag when consent is accepted and measurement ID is configured. */
export function loadMarketingAnalytics() {
  if (typeof window === 'undefined') return
  if (!isMarketingHost()) return
  if (getCookieConsent() !== 'accepted') return
  const id = measurementId()
  if (!id || injected) return
  injected = true

  window.dataLayer = window.dataLayer || []
  function gtag(...args) {
    window.dataLayer.push(args)
  }
  window.gtag = gtag
  gtag('js', new Date())
  gtag('config', id, { anonymize_ip: true })

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`
  document.head.appendChild(script)
}

/**
 * @param {string} eventName
 * @param {Record<string, string | number | boolean | undefined>} [params]
 */
export function trackMarketingEvent(eventName, params = {}) {
  if (typeof window === 'undefined') return
  if (!isMarketingHost()) return
  if (getCookieConsent() !== 'accepted') return
  if (typeof window.gtag !== 'function') return
  window.gtag('event', eventName, params)
}

export function trackCtaClick(label, location) {
  trackMarketingEvent('cta_click', { cta_label: label, cta_location: location })
}

export function trackDemoSubmit() {
  trackMarketingEvent('demo_submit')
}

export function trackContactSubmit() {
  trackMarketingEvent('contact_submit')
}

export function trackResourceDownload(slug) {
  trackMarketingEvent('resource_download', { resource_slug: slug })
}

/** @param {'contact' | 'demo'} formType */
export function trackFormStart(formType) {
  trackMarketingEvent('form_start', { form_type: formType })
}

/** @param {string} question */
export function trackFaqExpand(question) {
  trackMarketingEvent('faq_expand', { faq_question: question })
}

export function trackLoginClick(location = 'nav') {
  trackMarketingEvent('login_click', { click_location: location })
}

/** @param {string} tabId */
export function trackProductPreviewTab(tabId) {
  trackMarketingEvent('product_preview_tab', { tab_id: tabId })
}
