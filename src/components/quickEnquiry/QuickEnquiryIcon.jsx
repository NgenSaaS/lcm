/** Quick enquiry mark — lightning + optional cargo badge */
export function QuickEnquiryIcon({ className = 'h-6 w-6', variant = 'on-red', showCrate = true }) {
  /** @type {Record<string, { bolt: string, crateFill: string, crateStroke: string, plus: string }>} */
  const palette = {
    /** Red button — blue lightning (FAB default) */
    'on-red': {
      bolt: '#2563eb',
      crateFill: '#2563eb',
      crateStroke: '#1d4ed8',
      plus: '#ffffff',
    },
    /** Blue button — red lightning */
    'on-blue': {
      bolt: '#dc2626',
      crateFill: '#dc2626',
      crateStroke: '#b91c1c',
      plus: '#ffffff',
    },
    /** Legacy gradient header — white bolt, red crate */
    'on-gradient': {
      bolt: '#ffffff',
      crateFill: '#dc2626',
      crateStroke: '#ffffff',
      plus: '#ffffff',
    },
  }

  const c = palette[variant] || palette['on-red']

  return (
    <svg className={`qe-icon ${className}`} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <path
        d="M17.5 3L8 17.5H14.5L13.5 29L24 12.5H17.5V3Z"
        fill={c.bolt}
        stroke={c.bolt}
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      {showCrate ? (
        <>
          <rect x="19" y="19" width="10" height="10" rx="2" fill={c.crateFill} stroke={c.crateStroke} strokeWidth="1.5" />
          <path className="qe-icon__plus" d="M22 24h4M24 22v4" stroke={c.plus} strokeWidth="1.25" strokeLinecap="round" />
        </>
      ) : null}
    </svg>
  )
}
