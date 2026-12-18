import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from './Button'
import { useMotion } from '../../theme/useMotion'

export function Modal({ open, title, children, onClose, wide }) {
  const motionCfg = useMotion()

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: motionCfg.fast, ease: motionCfg.ease }}
        >
          <button
            type="button"
            className="no-print absolute inset-0 bg-[var(--lcm-overlay)] backdrop-blur-sm"
            aria-label="Close dialog"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: motionCfg.medium, ease: motionCfg.ease }}
            className={`lcm-elev-lg relative z-10 max-h-[min(90dvh,720px)] w-full max-w-[calc(100vw-1.5rem)] overflow-y-auto border border-[var(--lcm-border)] bg-[var(--lcm-surface-elevated)] p-4 text-[var(--lcm-text)] sm:max-h-[90vh] sm:max-w-[calc(100vw-2rem)] sm:p-6 ${
              wide ? 'sm:max-w-4xl' : 'sm:max-w-lg'
            }`}
          >
            <div className="no-print mb-4 flex items-start justify-between gap-4">
              <h2 className="text-lg font-bold text-[var(--lcm-text)]">{title}</h2>
              <Button type="button" variant="ghost" className="!px-2 !py-1" onClick={onClose}>
                ✕
              </Button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
