import { useEffect } from 'react'
import { isMarketingHost } from '../../utils/marketingHost'
import { MARKETING_CONTACT, MARKETING_BRAND_NAME, MARKETING_META } from '../../config/marketingContact'
import { MARKETING_PLANS } from '../../config/marketingPricing'
import { MARKETING_FAQS } from '../../config/marketingFaq'
import { BRAND_LOGO_HEADER } from '../../config/brandAssets'

/**
 * Apex JSON-LD: Organization, SoftwareApplication, FAQPage.
 */
export function MarketingJsonLd() {
  useEffect(() => {
    if (typeof document === 'undefined' || !isMarketingHost()) return undefined

    const origin = window.location.origin
    const logoUrl = `${origin}${BRAND_LOGO_HEADER.split('?')[0]}`

    const graph = [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: MARKETING_CONTACT.company,
        url: origin,
        email: MARKETING_CONTACT.email,
        logo: logoUrl,
        address: {
          '@type': 'PostalAddress',
          addressLocality: MARKETING_CONTACT.address,
          addressCountry: 'IN',
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${origin}/#software`,
        name: MARKETING_BRAND_NAME,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        description: MARKETING_META.description,
        url: origin,
        publisher: { '@id': `${origin}/#organization` },
        offers: MARKETING_PLANS.map((p) => ({
          '@type': 'Offer',
          name: `${p.name} (${p.seats} seats)`,
          price: String(p.fromPriceInr),
          priceCurrency: 'INR',
          description: `From ₹${p.fromPriceInr.toLocaleString('en-IN')} per seat / month (list price)`,
          url: `${origin}/request-demo?plan=${p.id}`,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${origin}/#faq`,
        mainEntity: MARKETING_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      },
    ]

    const payload = {
      '@context': 'https://schema.org',
      '@graph': graph,
    }

    let el = document.getElementById('ngensaas-marketing-jsonld')
    if (!el) {
      el = document.createElement('script')
      el.type = 'application/ld+json'
      el.id = 'ngensaas-marketing-jsonld'
      document.head.appendChild(el)
    }
    el.textContent = JSON.stringify(payload)

    return () => {
      el?.remove()
    }
  }, [])

  return null
}
