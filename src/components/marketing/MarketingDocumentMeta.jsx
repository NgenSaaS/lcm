import { useEffect } from 'react'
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

/**
 * Apex / marketing routes — title, description, Open Graph for share cards.
 * Apex forces NgenSaaS; tenant hosts keep store branding.
 */
export function MarketingDocumentMeta({ title, description = MARKETING_META.description }) {
  const { name } = useMarketingBrand()
  const resolvedTitle = title || MARKETING_META.title || `${name} — Freight sales CRM for forwarders`

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    if (!isMarketingHost()) return undefined

    const prevTitle = document.title
    document.title = resolvedTitle
    upsertMeta('name', 'description', description)
    upsertMeta('property', 'og:title', resolvedTitle)
    upsertMeta('property', 'og:description', description)
    upsertMeta('property', 'og:image', MARKETING_META.ogImage)
    upsertMeta('property', 'og:type', 'website')
    upsertMeta('name', 'twitter:card', 'summary_large_image')
    upsertMeta('name', 'twitter:title', resolvedTitle)
    upsertMeta('name', 'twitter:description', description)
    upsertMeta('name', 'twitter:image', MARKETING_META.ogImage)

    return () => {
      document.title = prevTitle
    }
  }, [resolvedTitle, description])

  return null
}
