/**
 * Sidebar edge toggle: double chevrons (blue / red brand), no filled card.
 */
import { FaIcon } from '../ui/FaIcon'

export function SidebarCollapseToggle({ collapsed, onClick }) {
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const chevron = collapsed ? 'chevron-right' : 'chevron-left'

  return (
    <button
      type="button"
      className="group absolute top-1/2 z-40 flex h-14 w-5 -translate-y-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0 shadow-none transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lcm-focus-ring)] focus-visible:ring-offset-1"
      style={{ right: '-10px' }}
      onClick={onClick}
      title={label}
      aria-expanded={!collapsed}
      aria-label={label}
    >
      <span
        className="sidebar-collapse-grip inline-flex items-center gap-px py-3 opacity-70 transition-opacity group-hover:opacity-100"
        style={{ borderLeft: '2px solid var(--lcm-sidebar-border)' }}
        aria-hidden
      >
        <FaIcon
          icon={chevron}
          className="text-[12px] text-[var(--color-va-brand-word-1)] transition-colors group-hover:brightness-110"
        />
        <FaIcon
          icon={chevron}
          className="sidebar-collapse-chevron-2 text-[12px] text-[var(--color-va-brand-word-2)] transition-colors group-hover:brightness-110"
        />
      </span>
    </button>
  )
}
