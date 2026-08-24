import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { MARKETING_META } from '../../config/marketingContact'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'
import { isMarketingHost } from '../../utils/marketingHost'

function upsertMeta(attr, key, content) {
  if (!content) return
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel, href) {
  if (!href) return
  let el = document.head.querySelector(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

/**
 * Apex / marketing routes — title, description, Open Graph for share cards.
 * Apex forces NgenSaaS; tenant hosts keep store branding.
 */
export function MarketingDocumentMeta({ title, description = MARKETING_META.description }) {
  const { name } = useMarketingBrand()
  const location = useLocation()
  const resolvedTitle = title || MARKETING_META.title || `${name} — Freight sales CRM for forwarders`

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    if (!isMarketingHost()) return undefined

    const prevTitle = document.title
    const canonicalUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${location.pathname}${location.search || ''}`
        : ''
    const ogImage =
      typeof window !== 'undefined' && MARKETING_META.ogImage.startsWith('/')
        ? `${window.location.origin}${MARKETING_META.ogImage}`
        : MARKETING_META.ogImage

    document.title = resolvedTitle
    upsertMeta('name', 'description', description)
    upsertMeta('property', 'og:title', resolvedTitle)
    upsertMeta('property', 'og:description', description)
    upsertMeta('property', 'og:image', ogImage)
    upsertMeta('property', 'og:type', 'website')
    upsertMeta('property', 'og:url', canonicalUrl)
    upsertLink('canonical', canonicalUrl)
    upsertMeta('name', 'twitter:card', 'summary_large_image')
    upsertMeta('name', 'twitter:title', resolvedTitle)
    upsertMeta('name', 'twitter:description', description)
    upsertMeta('name', 'twitter:image', ogImage)

    return () => {
      document.title = prevTitle
    }
  }, [resolvedTitle, description, location.pathname, location.search])

  return null
}
