import { MarketingLayout } from '../../layouts/MarketingLayout'
import { MarketingContactSection } from '../../components/marketing/MarketingContactSection'
import { MarketingDocumentMeta } from '../../components/marketing/MarketingDocumentMeta'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'

/**
 * Standalone contact page — same balanced contact block as landing.
 */
export function ContactPage() {
  const { name } = useMarketingBrand()
  return (
    <MarketingLayout>
      <MarketingDocumentMeta
        title={`Contact — ${name}`}
        description={`Contact ${name} about fit, migration, or enterprise rollout.`}
      />
      <MarketingContactSection />
    </MarketingLayout>
  )
}
