/**
 * Sidebar edge toggle: double chevrons, first blue / second red (theme brand colors).
 */
import { FaIcon } from '../ui/FaIcon'

export function SidebarCollapseToggle({ collapsed, onClick }) {
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const chevron = collapsed ? 'chevron-right' : 'chevron-left'

  return (
    <button
      type="button"
      className="group absolute top-1/2 z-40 flex h-[55px] w-7 -translate-y-1/2 cursor-pointer flex-col items-center justify-center border border-[var(--lcm-sidebar-border)] bg-[var(--lcm-sidebar)] p-0 shadow-[var(--lcm-shadow-sm)] transition-transform hover:scale-105 focus:outline-none focus-visible:scale-105 active:scale-95"
      style={{ right: '-14px' }}
      onClick={onClick}
      title={label}
      aria-expanded={!collapsed}
      aria-label={label}
    >
      <span className="inline-flex items-center gap-0.5 leading-none" aria-hidden>
        <FaIcon
          icon={chevron}
          className="text-[13px] text-[var(--color-va-brand-word-1)] transition-colors group-hover:brightness-110"
        />
        <FaIcon
          icon={chevron}
          className="text-[13px] text-[var(--color-va-brand-word-2)] transition-colors group-hover:brightness-110"
        />
      </span>
    </button>
  )
}
