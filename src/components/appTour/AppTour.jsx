import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../ui/Button'
import { getTourStepsForRole } from '../../services/appTour/tourManifest'
import { markTourCompletedForRole } from '../../services/appTour/tourStorage'

function findTargetRect(targetId) {
  if (!targetId) return null
  const el = document.querySelector(`[data-tour="${targetId}"]`)
  if (!el) return null
  const r = el.getBoundingClientRect()
  const pad = 6
  return {
    top: Math.max(8, r.top - pad),
    left: Math.max(8, r.left - pad),
    width: r.width + pad * 2,
    height: r.height + pad * 2,
  }
}

export function AppTour({ role, open, onClose }) {
  const steps = getTourStepsForRole(role)
  const [index, setIndex] = useState(0)
  const [spot, setSpot] = useState(null)

  const step = steps[index]
  const isLast = index >= steps.length - 1

  const refreshSpot = useCallback(() => {
    if (!step?.target) {
      setSpot(null)
      return
    }
    setSpot(findTargetRect(step.target))
  }, [step])

  useEffect(() => {
    if (!open) return
    setIndex(0)
    // Admin items sit in a collapsible sidebar group; open it so every step has its target.
    window.dispatchEvent(new CustomEvent('lcm:nav-expand-all'))
  }, [open, role])

  useLayoutEffect(() => {
    if (!open || !step) return
    refreshSpot()
    const onResize = () => refreshSpot()
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onResize, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onResize, true)
    }
  }, [open, step, index, refreshSpot])

  function finish() {
    if (role) markTourCompletedForRole(role)
    onClose()
  }

  function next() {
    if (isLast) finish()
    else setIndex((i) => i + 1)
  }

  if (!open || !step || typeof document === 'undefined') return null

  const panel = (
    <div className="fixed inset-0 z-[200]" role="dialog" aria-modal="true" aria-labelledby="app-tour-title">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/55 backdrop-blur-[1px]"
        aria-label="Close tour"
        onClick={() => finish()}
      />
      {spot ? (
        <div
          className="pointer-events-none absolute rounded-md ring-2 ring-[var(--color-va-blue)] ring-offset-2 ring-offset-transparent shadow-[0_0_0_9999px_rgba(15,23,42,0.55)]"
          style={{
            top: spot.top,
            left: spot.left,
            width: spot.width,
            height: spot.height,
          }}
        />
      ) : null}
      <div
        className={`absolute z-[201] w-[min(22rem,calc(100vw-2rem))] border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-600 dark:bg-slate-900 ${
          spot
            ? ''
            : 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2'
        }`}
        style={
          spot
            ? {
                top: Math.min(window.innerHeight - 200, spot.top + spot.height + 12),
                left: Math.min(window.innerWidth - 360, Math.max(12, spot.left)),
              }
            : undefined
        }
      >
        <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-va-blue)]">
          Step {index + 1} of {steps.length}
        </p>
        <h2 id="app-tour-title" className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
          {step.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{step.body}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => finish()}>
            Skip
          </Button>
          <Button type="button" variant="primary" onClick={next}>
            {isLast ? 'Done' : 'Next'}
          </Button>
        </div>
      </div>
    </div>
  )

  return createPortal(panel, document.body)
}
