import { useEffect, useRef, useState } from 'react'

/** 0..1 → widths (in % of the full bar) of the red first half and the blue second half. */
export function scrollProgressSegments(progress) {
  const p = Math.min(1, Math.max(0, Number(progress) || 0))
  return {
    red: Math.min(p, 0.5) * 100,
    blue: Math.max(p - 0.5, 0) * 100,
  }
}

function readProgress() {
  if (typeof window === 'undefined') return 0
  const doc = document.documentElement
  const max = Math.max(1, doc.scrollHeight - window.innerHeight)
  return window.scrollY / max
}

/**
 * Brand bar that doubles as the page's scroll progress: the red half fills over the first
 * half of the page, the blue half over the second. Thin, fixed to the top edge, above the header.
 */
export function MarketingScrollProgress() {
  const [progress, setProgress] = useState(() => readProgress())
  const frame = useRef(0)

  useEffect(() => {
    const update = () => {
      frame.current = 0
      setProgress(readProgress())
    }
    const onScroll = () => {
      if (!frame.current) frame.current = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame.current) window.cancelAnimationFrame(frame.current)
    }
  }, [])

  const { red, blue } = scrollProgressSegments(progress)
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100)

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 h-[3px] bg-[var(--lcm-border,#e2e8f0)]/60"
      role="progressbar"
      aria-label="Page scroll progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      data-testid="marketing-scroll-progress"
    >
      <div
        className="absolute inset-y-0 left-0 bg-[var(--lcm-danger,#FF1E2A)]"
        style={{ width: `${red}%` }}
        data-segment="red"
      />
      <div
        className="absolute inset-y-0 left-1/2 bg-[var(--lcm-primary,#1E90FF)]"
        style={{ width: `${blue}%` }}
        data-segment="blue"
      />
    </div>
  )
}
