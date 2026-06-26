import { useEffect, useRef } from 'react'
import { drawLightningStrike, spawnStrikeBurst } from './lightningRenderer'

const CANVAS = 240
const CENTER = CANVAS / 2
const STRIKE_RADIUS = 92

/**
 * Canvas lightning field — jagged arcs with blue/white electric glow.
 */
export function LightningField({ active = true }) {
  const canvasRef = useRef(null)
  const strikesRef = useRef([])
  const rafRef = useRef(0)
  const nextSpawnRef = useRef(0)

  useEffect(() => {
    if (!active) return undefined
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = CANVAS * dpr
    canvas.height = CANVAS * dpr
    canvas.style.width = `${CANVAS}px`
    canvas.style.height = `${CANVAS}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    strikesRef.current = spawnStrikeBurst(CENTER, CENTER, STRIKE_RADIUS)
    nextSpawnRef.current = performance.now() + 320

    const tick = (now) => {
      if (now >= nextSpawnRef.current) {
        strikesRef.current.push(...spawnStrikeBurst(CENTER, CENTER, STRIKE_RADIUS))
        nextSpawnRef.current = now + 280 + Math.random() * 520
      }

      ctx.clearRect(0, 0, CANVAS, CANVAS)

      const pulse = 0.55 + Math.sin(now / 380) * 0.12
      const grad = ctx.createRadialGradient(CENTER, CENTER, 8, CENTER, CENTER, STRIKE_RADIUS * 0.75)
      grad.addColorStop(0, `rgba(37, 99, 235, ${0.22 * pulse})`)
      grad.addColorStop(0.45, `rgba(59, 130, 246, ${0.1 * pulse})`)
      grad.addColorStop(1, 'rgba(37, 99, 235, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(CENTER, CENTER, STRIKE_RADIUS * 0.75, 0, Math.PI * 2)
      ctx.fill()

      strikesRef.current = strikesRef.current.filter((s) => drawLightningStrike(ctx, s, now))

      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [active])

  return (
    <canvas
      ref={canvasRef}
      className="qeb-lightning-canvas"
      aria-hidden
      width={CANVAS}
      height={CANVAS}
    />
  )
}
