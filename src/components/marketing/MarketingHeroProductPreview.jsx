import { useState } from 'react'
import { MARKETING_PRODUCT_SHOTS } from '../../config/marketingImages'
import { trackProductPreviewTab } from '../../utils/marketingAnalytics'

/**
 * Compact product UI preview for the hero (above the fold on desktop).
 */
export function MarketingHeroProductPreview() {
  const shots = MARKETING_PRODUCT_SHOTS
  const [active, setActive] = useState(shots[0]?.id ?? 'enquiries')
  const current = shots.find((s) => s.id === active) ?? shots[0]

  if (!current) return null

  return (
    <div
      className="hidden w-full max-w-md lg:block"
      aria-label="NgenSaaS product preview"
    >
      <div className="border border-white/20 bg-slate-900/60 p-2 backdrop-blur-sm">
        <div className="flex gap-1 border-b border-white/10 pb-2" role="tablist">
          {shots.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active === s.id}
              className={`px-3 py-1.5 text-xs font-semibold ${
                active === s.id
                  ? 'bg-[var(--lcm-primary,#2563eb)] text-white'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
              onClick={() => {
                setActive(s.id)
                trackProductPreviewTab(s.id)
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="mt-2 overflow-hidden bg-white" role="tabpanel">
          <img
            src={current.src}
            alt={current.alt}
            width={480}
            height={320}
            loading="eager"
            className="h-auto w-full"
          />
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-blue-100/80">
        Live workspace preview — enquiries, quotes & portal
      </p>
    </div>
  )
}
