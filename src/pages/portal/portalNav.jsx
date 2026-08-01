export const PORTAL_NAV = [
  { to: '/portal/enquiries', labelKey: 'portal.nav.enquiries', icon: 'enquiries' },
  { to: '/portal/quotations', labelKey: 'portal.nav.quotations', icon: 'quotations' },
  { to: '/portal/invoices', labelKey: 'portal.nav.invoices', icon: 'invoices' },
  { to: '/portal/shipments', labelKey: 'portal.nav.shipments', icon: 'shipments' },
  { to: '/portal/reports', labelKey: 'portal.nav.reports', icon: 'reports' },
  { to: '/portal/help', labelKey: 'portal.nav.help', icon: 'help' },
]

export function PortalNavIcon({ name, className = 'h-4 w-4' }) {
  const common = {
    className,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    viewBox: '0 0 24 24',
    'aria-hidden': true,
  }
  switch (name) {
    case 'enquiries':
      return (
        <svg {...common}>
          <path d="M4 6h16M4 12h10M4 18h14" />
        </svg>
      )
    case 'quotations':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      )
    case 'invoices':
      return (
        <svg {...common}>
          <rect x="4" y="3" width="16" height="18" rx="1" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
      )
    case 'shipments':
      return (
        <svg {...common}>
          <path d="M3 8h13l5 4v5H3z" />
          <circle cx="7.5" cy="17.5" r="1.5" />
          <circle cx="16.5" cy="17.5" r="1.5" />
        </svg>
      )
    case 'reports':
      return (
        <svg {...common}>
          <path d="M4 19V5M4 19h16M8 15v-4M12 15V8M16 15v-6" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" />
        </svg>
      )
  }
}
