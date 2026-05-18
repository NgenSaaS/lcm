/**
 * Sidebar edge toggle: double chevrons, first blue / second red (theme brand colors).
 */
export function SidebarCollapseToggle({ collapsed, onClick }) {
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const chevron = collapsed ? '›' : '‹'

  return (
    <button
      type="button"
      className="group absolute top-1/2 right-0 z-30 flex h-[55px] w-[25px] -translate-y-1/2 translate-x-1/2 flex-col items-center justify-center border-0 bg-transparent p-0 shadow-none transition-transform hover:scale-110 focus:outline-none focus-visible:scale-110 active:scale-95"
      onClick={onClick}
      title={label}
      aria-expanded={!collapsed}
      aria-label={label}
    >
      <span
        className="inline-flex items-center gap-0.5 text-[21px] font-extrabold leading-none tracking-tighter drop-shadow-sm"
        aria-hidden
      >
        <span className="text-[var(--color-va-brand-word-1)] transition-colors group-hover:brightness-110">
          {chevron}
        </span>
        <span className="text-[var(--color-va-brand-word-2)] transition-colors group-hover:brightness-110">
          {chevron}
        </span>
      </span>
    </button>
  )
}
