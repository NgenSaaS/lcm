import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingContactSection } from '../../components/marketing/MarketingContactSection'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { MARKETING_SEO } from '../../config/marketingSeo'

/**
 * Standalone contact page — same balanced contact block as landing.
 */
export function ContactPage() {
  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={MARKETING_SEO.contact.title}
        description={MARKETING_SEO.contact.description}
      />
      <MarketingContactSection />
    </MarketingLayout>
  )
}
