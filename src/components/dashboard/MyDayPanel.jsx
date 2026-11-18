import { Link } from 'react-router'
import { Card } from '../ui/Card'
import { formatMoney } from '../../utils/dashboardInsights'

function formatDay(iso) {
  if (!iso) return ''
  try {
    return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  } catch {
    return iso
  }
}

function route(e) {
  return [e.originCity, e.destCity].filter(Boolean).join(' → ')
}

const SHOW = 5

/**
 * One "to-do" group: a count, the first few records as links, and a way to see the rest.
 */
function ActionGroup({ id, title, help, count, items, renderItem, emptyText, seeAllTo, seeAllLabel }) {
  const headingId = `myday-${id}`
  return (
    <section aria-labelledby={headingId} className="lcm-card flex min-w-0 flex-col border border-[var(--lcm-border)] bg-[var(--lcm-surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id={headingId} className="text-sm font-semibold text-[var(--lcm-text)]">
            {title}
          </h3>
          <p className="text-xs text-[var(--lcm-text-muted)]">{help}</p>
        </div>
        <span
          className={`min-w-9 px-2 py-1 text-center text-lg font-bold tabular-nums ${
            count ? 'bg-[var(--lcm-accent-soft)] text-[var(--lcm-accent-ink)]' : 'text-[var(--lcm-text-muted)]'
          }`}
          aria-label={`${count} ${count === 1 ? 'item' : 'items'}`}
        >
          {count}
        </span>
      </div>
      {items.length ? (
        <ul className="mt-3 divide-y divide-[var(--lcm-border)] text-sm">
          {items.slice(0, SHOW).map((it) => (
            <li key={it.id} className="py-2">
              {renderItem(it)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-[var(--lcm-text-muted)]">{emptyText}</p>
      )}
      {count > Math.min(items.length, SHOW) && seeAllTo ? (
        <Link to={seeAllTo} className="mt-auto pt-2 text-xs font-semibold underline">
          {seeAllLabel || `See all ${count}`}
        </Link>
      ) : null}
    </section>
  )
}

function EnquiryLine({ e, meta }) {
  return (
    <Link to={`/enquiries/${e.id}`} className="block min-w-0 hover:underline">
      <span className="block truncate font-medium text-[var(--lcm-text)]">{e.clientName || e.enquiryId || 'Enquiry'}</span>
      <span className="block truncate text-xs text-[var(--lcm-text-muted)]">
        {[e.enquiryId, route(e), meta].filter(Boolean).join(' · ')}
      </span>
    </Link>
  )
}

/**
 * UX-05 — the first thing a salesperson sees: what to chase today, with one click to each record.
 * @param {{ data: object | null, loading: boolean, inboxPending: number | null, error?: boolean }} props
 */
export function MyDayPanel({ data, loading, inboxPending, error }) {
  if (loading) {
    return (
      <Card title="My day" subtitle="Loading what needs your attention…">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 animate-pulse bg-[var(--lcm-surface-muted,#f1f5f9)]" />
          ))}
        </div>
      </Card>
    )
  }
  if (error || !data) {
    return (
      <Card title="My day">
        <p className="text-sm text-[var(--lcm-text-muted)]">
          We could not load your to-do list just now. Your enquiries and quotations are still available from the menu.
        </p>
      </Card>
    )
  }
  const team = data.scope === 'team'
  const total =
    data.followUpsDue.count + data.newEnquiries.count + data.quotesAwaitingReply.count + data.enquiriesExpiring.count
  return (
    <Card
      title="My day"
      subtitle={
        total
          ? `${total} ${total === 1 ? 'thing needs' : 'things need'} attention${team ? ' across the team' : ''}.`
          : `You are all caught up${team ? ' across the team' : ''}.`
      }
    >
      {inboxPending ? (
        <Link
          to="/automation/inbox"
          className="mb-3 flex items-center justify-between gap-3 border border-[var(--lcm-info)] bg-[var(--lcm-info-soft)] px-4 py-3 text-sm text-[var(--lcm-info-ink)]"
        >
          <span>
            <strong>{inboxPending}</strong> new {inboxPending === 1 ? 'lead is' : 'leads are'} waiting in the enquiry inbox for
            you to review.
          </span>
          <span className="font-semibold underline">Review now</span>
        </Link>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <ActionGroup
          id="followups"
          title="Follow-ups due"
          help="Today or overdue"
          count={data.followUpsDue.count}
          items={data.followUpsDue.items}
          emptyText="No follow-ups due."
          seeAllTo="/enquiries"
          renderItem={(e) => <EnquiryLine e={e} meta={e.dueDate ? `due ${formatDay(e.dueDate)}` : ''} />}
        />
        <ActionGroup
          id="new"
          title="New enquiries"
          help="Not started yet, oldest first"
          count={data.newEnquiries.count}
          items={data.newEnquiries.items}
          emptyText="No new enquiries waiting."
          seeAllTo="/enquiries"
          renderItem={(e) => (
            <EnquiryLine e={e} meta={e.ageDays ? `${e.ageDays} ${e.ageDays === 1 ? 'day' : 'days'} old` : 'today'} />
          )}
        />
        <ActionGroup
          id="quotes"
          title="Quotes waiting for a reply"
          help="Sent 3+ days ago, no answer"
          count={data.quotesAwaitingReply.count}
          items={data.quotesAwaitingReply.items}
          emptyText="No quotes waiting on customers."
          seeAllTo="/quotations"
          renderItem={(q) => (
            <Link to={`/quotations/${q.id}`} className="block min-w-0 hover:underline">
              <span className="block truncate font-medium text-[var(--lcm-text)]">{q.clientName || q.quoteId}</span>
              <span className="block truncate text-xs text-[var(--lcm-text-muted)]">
                {[q.quoteId, q.finalAmount ? formatMoney(q.finalAmount) : null, `waiting ${q.daysWaiting} days`]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </Link>
          )}
        />
        <ActionGroup
          id="expiring"
          title="Expiring this week"
          help="Enquiry validity ends within 7 days"
          count={data.enquiriesExpiring.count}
          items={data.enquiriesExpiring.items}
          emptyText="Nothing expiring this week."
          seeAllTo="/enquiries"
          renderItem={(e) => <EnquiryLine e={e} meta={e.dueDate ? `ends ${formatDay(e.dueDate)}` : ''} />}
        />
      </div>
    </Card>
  )
}
