/**
 * Procedural jagged lightning — midpoint displacement + branches.
 * Inspired by real cloud-to-ground strikes (bright core, blue halo).
 */

/** @typedef {{ x: number, y: number }[]} SegmentPath */

/**
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {number} displacement
 * @param {SegmentPath} out
 */
function buildJaggedPath(x1, y1, x2, y2, displacement, out) {
  if (displacement < 2.2) {
    out.push({ x: x2, y: y2 })
    return
  }
  const mx = (x1 + x2) / 2 + (Math.random() - 0.5) * displacement
  const my = (y1 + y2) / 2 + (Math.random() - 0.5) * displacement
  buildJaggedPath(x1, y1, mx, my, displacement / 1.82, out)
  buildJaggedPath(mx, my, x2, y2, displacement / 1.82, out)
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} angleRad
 * @param {number} length
 */
export function createLightningStrike(cx, cy, angleRad, length) {
  const endX = cx + Math.cos(angleRad) * length
  const endY = cy + Math.sin(angleRad) * length
  /** @type {SegmentPath} */
  const main = [{ x: cx, y: cy }]
  buildJaggedPath(cx, cy, endX, endY, length / 3.2, main)

  /** @type {SegmentPath[]} */
  const branches = []
  const branchCount = 1 + Math.floor(Math.random() * 3)
  for (let i = 0; i < branchCount; i += 1) {
    const idx = 2 + Math.floor(Math.random() * Math.max(1, main.length - 3))
    const origin = main[Math.min(idx, main.length - 1)]
    const bAngle = angleRad + (Math.random() - 0.5) * 1.4
    const bLen = length * (0.22 + Math.random() * 0.35)
    const bx = origin.x + Math.cos(bAngle) * bLen
    const by = origin.y + Math.sin(bAngle) * bLen
    const branch = [{ x: origin.x, y: origin.y }]
    buildJaggedPath(origin.x, origin.y, bx, by, bLen / 2.8, branch)
    branches.push(branch)
  }

  return {
    main,
    branches,
    born: performance.now(),
    lifeMs: 140 + Math.random() * 180,
    intensity: 0.75 + Math.random() * 0.25,
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SegmentPath} path
 */
function strokePath(ctx, path) {
  if (path.length < 2) return
  ctx.beginPath()
  ctx.moveTo(path[0].x, path[0].y)
  for (let i = 1; i < path.length; i += 1) {
    ctx.lineTo(path[i].x, path[i].y)
  }
  ctx.stroke()
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ main: SegmentPath, branches: SegmentPath[], born: number, lifeMs: number, intensity: number }} strike
 * @param {number} now
 */
export function drawLightningStrike(ctx, strike, now) {
  const age = now - strike.born
  const t = age / strike.lifeMs
  if (t >= 1) return false

  // Quick flash then decay — like a real strike
  let alpha = strike.intensity
  if (t < 0.08) alpha *= 0.4 + (t / 0.08) * 0.6
  else alpha *= Math.max(0, 1 - (t - 0.08) / 0.92)

  const paths = [strike.main, ...strike.branches]

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalCompositeOperation = 'lighter'

  for (const path of paths) {
    // Subtle edge for contrast on light UI backgrounds
    ctx.shadowBlur = 0
    ctx.strokeStyle = `rgba(30, 64, 175, ${alpha * 0.18})`
    ctx.lineWidth = 9
    strokePath(ctx, path)

    // Outer blue corona
    ctx.shadowColor = 'rgba(37, 99, 235, 0.95)'
    ctx.shadowBlur = 18
    ctx.strokeStyle = `rgba(96, 165, 250, ${alpha * 0.45})`
    ctx.lineWidth = 7
    strokePath(ctx, path)

    // Violet-blue mid glow
    ctx.shadowBlur = 10
    ctx.strokeStyle = `rgba(147, 197, 253, ${alpha * 0.65})`
    ctx.lineWidth = 3.5
    strokePath(ctx, path)

    // Bright core
    ctx.shadowBlur = 4
    ctx.shadowColor = 'rgba(255, 255, 255, 0.9)'
    ctx.strokeStyle = `rgba(240, 249, 255, ${alpha * 0.95})`
    ctx.lineWidth = 1.8
    strokePath(ctx, path)

    // White-hot filament
    ctx.shadowBlur = 0
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`
    ctx.lineWidth = 0.85
    strokePath(ctx, path)
  }

  ctx.restore()
  return true
}

/** Spawn strikes radiating from center — some long, some short forks */
export function spawnStrikeBurst(cx, cy, size) {
  /** @type {ReturnType<typeof createLightningStrike>[]} */
  const out = []
  const count = 1 + Math.floor(Math.random() * 2)
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const len = size * (0.55 + Math.random() * 0.45)
    out.push(createLightningStrike(cx, cy, angle, len))
  }
  // Occasional dominant bolt upward/outward
  if (Math.random() > 0.45) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.9
    out.push(createLightningStrike(cx, cy, angle, size * 0.85))
  }
  return out
}
