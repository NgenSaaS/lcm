import { useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useAppStore } from '../../store/useAppStore'
import { sectionsForRole } from './helpManifest'
import { Button } from '../../components/ui/Button'
import { clearTourCompletedForRole, dispatchStartAppTour } from '../../services/appTour/tourStorage'

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

function extractHeadings(markdown) {
  const heads = []
  for (const line of String(markdown || '').split('\n')) {
    const m = /^(#{2,3})\s+(.+?)(?:\s+\{#([^}]+)\})?\s*$/.exec(line.trim())
    if (!m) continue
    const level = m[1].length
    const title = m[2].replace(/\s+\{#[^}]+\}\s*$/, '').trim()
    const id = m[3] || slugify(title)
    heads.push({ level, title, id })
  }
  return heads
}

const HEADING_ID = /^(#{1,6}\s+.+?)\s+\{#([^}]+)\}\s*$/gm

/**
 * Manual pages mark headings with `{#anchor}`. Strip the marker from the visible text
 * (UX-01: it was showing in titles) and keep the anchor as the heading id.
 */
function splitHeadingIds(markdown) {
  const ids = new Map()
  const clean = String(markdown || '').replace(HEADING_ID, (_, head, id) => {
    ids.set(head.replace(/^#+\s+/, '').trim(), id)
    return head
  })
  return { clean, ids }
}

function textOf(children) {
  if (typeof children === 'string') return children
  if (Array.isArray(children)) return children.map(textOf).join('')
  if (children && typeof children === 'object' && children.props) return textOf(children.props.children)
  return ''
}

function MarkdownBody({ markdown }) {
  const { clean, ids } = splitHeadingIds(markdown)
  const idFor = (children) => ids.get(textOf(children).trim()) || slugify(children)
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => {
          const id = idFor(children)
          return (
            <h1 id={id} className="mb-4 text-2xl font-bold text-slate-900 dark:text-white">
              {children}
            </h1>
          )
        },
        h2: ({ children }) => {
          const id = idFor(children)
          return (
            <h2 id={id} className="mb-3 mt-8 scroll-mt-24 text-lg font-bold text-slate-900 dark:text-white">
              {children}
            </h2>
          )
        },
        h3: ({ children }) => {
          const id = idFor(children)
          return (
            <h3 id={id} className="mb-2 mt-6 scroll-mt-24 text-base font-semibold text-slate-800 dark:text-slate-100">
              {children}
            </h3>
          )
        },
        p: ({ children }) => <p className="mb-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{children}</p>,
        ul: ({ children }) => <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">{children}</ul>,
        ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">{children}</ol>,
        a: ({ href, children }) => (
          <a href={href} className="font-medium text-[var(--color-va-blue)] underline-offset-2 hover:underline">
            {children}
          </a>
        ),
        code: ({ children }) => (
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">{children}</code>
        ),
      }}
    >
      {clean}
    </ReactMarkdown>
  )
}

export function HelpPage() {
  const role = useEffectiveRole()
  const appTourEnabled = useAppStore((s) => s.appTourEnabled)
  const canViewAll = role === 'admin' || role === 'boss'
  const isPortal = role === 'client_portal'
  const [viewAll, setViewAll] = useState(false)

  const sections = useMemo(
    () => sectionsForRole(role, { includeAllRoles: viewAll && canViewAll }),
    [role, viewAll, canViewAll],
  )

  const [activeId, setActiveId] = useState(() => sections[0]?.id || 'getting-started')
  const active = sections.find((s) => s.id === activeId) || sections[0]
  const headings = useMemo(() => extractHeadings(active?.markdown), [active])

  function scrollTo(id) {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {isPortal ? 'Client portal help' : 'User manual'}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {isPortal
            ? 'How to sign in, change your password, and use your portal pages.'
            : (
              <>
                Role-based guides for using the CRM. Content matches the documentation in{' '}
                <code className="text-xs">docs/user-manual/</code>.
              </>
            )}
        </p>
        {appTourEnabled ? (
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (role) clearTourCompletedForRole(role)
                dispatchStartAppTour()
              }}
            >
              Take the app tour
            </Button>
          </div>
        ) : null}
        {canViewAll ? (
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={viewAll}
              onChange={(e) => setViewAll(e.target.checked)}
              className="rounded border-slate-300"
            />
            Show all role guides
          </label>
        ) : null}
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="w-full shrink-0 lg:w-56">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--color-va-blue)]">Sections</p>
          <nav className="flex flex-col gap-1 border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveId(s.id)}
                className={`px-3 py-2 text-left text-sm font-medium transition ${
                  active?.id === s.id
                    ? 'bg-[var(--color-va-blue-soft)] text-[var(--color-va-blue)]'
                    : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {s.title}
              </button>
            ))}
          </nav>
          {headings.length > 0 ? (
            <>
              <p className="mb-2 mt-6 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--color-va-blue)]">
                On this page
              </p>
              <nav className="flex flex-col gap-0.5 border border-slate-200 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900">
                {headings.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => scrollTo(h.id)}
                    className={`py-1.5 text-left text-slate-600 hover:text-[var(--color-va-blue)] dark:text-slate-400 ${h.level === 3 ? 'pl-4' : 'pl-2'}`}
                  >
                    {h.title}
                  </button>
                ))}
              </nav>
            </>
          ) : null}
        </aside>

        <article className="min-w-0 flex-1 border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-6">
          <MarkdownBody markdown={active?.markdown || ''} />
        </article>
      </div>
    </div>
  )
}
