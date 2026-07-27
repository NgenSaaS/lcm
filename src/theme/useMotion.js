/**
 * Motion timings for JS-driven animation, derived from the same settings that
 * produce `--lcm-motion-*`. Keeps Framer Motion in step with CSS transitions
 * instead of hardcoding springs per component.
 *
 * Honours `prefers-reduced-motion` by collapsing every duration to ~0.
 */
import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { getPreset } from './presets'
import { motionDurations } from './tokens'

const REDUCED = Object.freeze({ fast: 0, medium: 0, slow: 0, ease: 'linear' })

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useMotion() {
  const animationSpeed = useAppStore((s) => s.animationSpeed)
  const themeId = useAppStore((s) => s.themeId)
  const [reduced, setReduced] = useState(prefersReducedMotion)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e) => setReduced(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return useMemo(() => {
    if (reduced) return REDUCED
    return motionDurations(animationSpeed, getPreset(themeId).motionMultiplier ?? 1)
  }, [animationSpeed, themeId, reduced])
}
