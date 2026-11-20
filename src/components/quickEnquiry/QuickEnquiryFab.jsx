import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { HarbourIcon } from '../../icons/harbour/HarbourIcon'
import { isTricolorTheme } from '../../theme/presets'
import { LightningField } from './LightningField'
import { QuickEnquiryWizard } from './QuickEnquiryWizard'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useAppStore } from '../../store/useAppStore'
import { isWorkspacelessPlatformAdmin } from '../../utils/authSession'
import { isApiMode } from '../../services/apiMode'
import { canUseSalesPipeline } from '../../utils/permissions'
import './quickEnquiryBot.css'

const STORAGE_KEY = 'logistics-crm-qeb-fab-pos'
const FAB_SIZE = 64
const EDGE = 20
const DRAG_THRESHOLD = 8
const FAB_BOT_SRC = '/images/quick-enquiry-bot.png'

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

function readStoredPos() {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (typeof p?.right === 'number' && typeof p?.bottom === 'number') return p
  } catch {
    /* noop */
  }
  return null
}

function defaultPos() {
  return { right: EDGE, bottom: EDGE }
}

export function QuickEnquiryFab() {
  const role = useEffectiveRole()
  const enabled = useAppStore((s) => s.quickEnquiryBotEnabled !== false)
  const authUser = useAppStore((s) => s.auth.user)
  const themeId = useAppStore((s) => s.themeId)
  const [open, setOpen] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [pos, setPos] = useState(() => readStoredPos() ?? defaultPos())
  const drag = useRef({
    active: false,
    moved: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startRight: 0,
    startBottom: 0,
  })
  const posRef = useRef(pos)
  posRef.current = pos

  // Platform operators without a workspace have no enquiries or clients to work with.
  const mayShow =
    Boolean(authUser) &&
    enabled &&
    canUseSalesPipeline(role) &&
    !(isApiMode() && isWorkspacelessPlatformAdmin(authUser))

  const persistPos = useCallback((p) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p))
    } catch {
      /* noop */
    }
  }, [])

  useEffect(() => {
    if (!mayShow) return
    const onResize = () => {
      setPos((p) => ({
        right: clamp(p.right, EDGE, window.innerWidth - FAB_SIZE - EDGE),
        bottom: clamp(p.bottom, EDGE, window.innerHeight - FAB_SIZE - EDGE),
      }))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [mayShow])

  function onPointerDown(e) {
    if (e.button !== 0) return
    drag.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startRight: posRef.current.right,
      startBottom: posRef.current.bottom,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onPointerMove(e) {
    if (!drag.current.active || drag.current.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.current.startX
    const dy = e.clientY - drag.current.startY
    if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
      if (!drag.current.moved) setIsDragging(true)
      drag.current.moved = true
    }
    if (!drag.current.moved) return
    const next = {
      right: clamp(drag.current.startRight - dx, EDGE, window.innerWidth - FAB_SIZE - EDGE),
      bottom: clamp(drag.current.startBottom - dy, EDGE, window.innerHeight - FAB_SIZE - EDGE),
    }
    setPos(next)
  }

  function onPointerUp(e) {
    if (!drag.current.active || drag.current.pointerId !== e.pointerId) return
    drag.current.active = false
    setIsDragging(false)
    e.currentTarget.releasePointerCapture(e.pointerId)
    if (drag.current.moved) {
      persistPos(posRef.current)
    } else {
      setOpen(true)
    }
  }

  if (!mayShow) return null
  const harbour = isTricolorTheme(themeId)

  const fabUi = (
    <>
      {!open ? (
        <div className="qeb-fab-anchor no-print" style={{ right: pos.right, bottom: pos.bottom }}>
          <div className={`qeb-fab-wrap ${harbour ? '' : 'allow-round'}`}>
            {harbour ? null : <span className="qeb-fab-ring allow-round" aria-hidden />}
            <button
              type="button"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              title="Quick enquiry — drag to move"
              aria-label="Quick enquiry — drag to move, click to open"
              className={`qeb-fab ${harbour ? '' : 'allow-round'} touch-none select-none ${isDragging ? 'qeb-fab--dragging' : ''}`}
            >
              {harbour ? (
                <HarbourIcon name="enquiry" size={30} />
              ) : (
                <img
                  src={FAB_BOT_SRC}
                  alt=""
                  width={FAB_SIZE}
                  height={FAB_SIZE}
                  className="qeb-fab-img allow-round"
                  draggable={false}
                />
              )}
            </button>
          </div>
          {harbour ? null : <LightningField active={!isDragging} />}
        </div>
      ) : null}
      <QuickEnquiryWizard open={open} onClose={() => setOpen(false)} />
    </>
  )

  if (typeof document === 'undefined') return fabUi
  return createPortal(fabUi, document.body)
}
