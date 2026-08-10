import { useEffect, useRef, useState } from 'react'
import { useInView, useReducedMotion } from 'framer-motion'
import { MarketingRevealItem, MarketingRevealStagger } from './MarketingReveal'

const STATS = [
  { value: 3, label: 'Freight modes', hint: 'Air · ocean · road' },
  { value: 4, label: 'Pipeline stages', hint: 'Enquiry → invoice' },
  { value: 3, label: 'Seat tiers', hint: 'Starter to Business' },
  { value: 1, label: 'Client portal', hint: 'Shipper self-serve' },
]

function CountUp({ target, active }) {
  const reduce = useReducedMotion()
  const [n, setN] = useState(reduce ? target : 0)

  useEffect(() => {
    if (!active || reduce) {
      setN(target)
      return undefined
    }
    setN(0)
    const start = performance.now()
    const dur = 900
    let raf = 0
    const tick = (t) => {
      const p = Math.min(1, (t - start) / dur)
      const eased = 1 - (1 - p) ** 3
      setN(Math.round(target * eased))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, target, reduce])

  return n
}

/**
 * Dense stats strip — blue field, red accents, staggered load + count-up.
 */
export function MarketingStatsStrip() {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '-10%' })

  return (
    <section
      ref={ref}
      className="bg-[var(--lcm-primary,#2563eb)]"
      aria-label="Product highlights"
    >
      <MarketingRevealStagger className="mx-auto grid max-w-6xl grid-cols-2 divide-x divide-y divide-white/15 lg:grid-cols-4 lg:divide-y-0">
        {STATS.map((s) => (
          <MarketingRevealItem key={s.label} className="px-6 py-10 text-center text-white">
            <div className="mx-auto mb-3 h-1 w-8 bg-[var(--lcm-danger,#dc2626)]" aria-hidden />
            <div className="text-4xl font-bold tabular-nums tracking-tight sm:text-5xl">
              <CountUp target={s.value} active={inView} />
            </div>
            <div className="mt-2 text-sm font-semibold uppercase tracking-wide">{s.label}</div>
            <div className="mt-1 text-xs text-blue-100">{s.hint}</div>
          </MarketingRevealItem>
        ))}
      </MarketingRevealStagger>
    </section>
  )
}
