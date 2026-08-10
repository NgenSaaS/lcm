import { MARKETING_BANNER_IMAGES } from '../../config/marketingImages'

/**
 * Slim multimodal strip — replaces the tall full-bleed slideshow.
 */
export function MarketingModeStrip() {
  return (
    <section
      className="border-b border-[var(--lcm-border,#e2e8f0)] bg-slate-900"
      aria-label="Freight modes"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-2 sm:grid-cols-4">
        {MARKETING_BANNER_IMAGES.map((img) => (
          <figure
            key={img.mode}
            className="relative aspect-[21/9] overflow-hidden border-r border-white/10 last:border-r-0 sm:aspect-[16/7]"
          >
            <img
              src={img.src}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-75 transition-opacity duration-300 hover:opacity-95"
            />
            <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 to-transparent px-3 pb-2.5 pt-8 text-[11px] font-bold uppercase tracking-[0.14em] text-white">
              {img.label}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}

/** @deprecated Prefer MarketingModeStrip — kept name for older imports */
export function MarketingBanner() {
  return <MarketingModeStrip />
}
