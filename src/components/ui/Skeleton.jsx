/**
 * Loading placeholder. Uses a strong border so it stays visible on light
 * surfaces — soft table-header fills alone read as an empty white page.
 */
export function Skeleton({ className = '' }) {
  return (
    <div
      aria-hidden
      className={`animate-pulse border border-[var(--lcm-border)] bg-[var(--lcm-table-header)] ${className}`}
    />
  )
}
