import { FaIcon } from '../ui/FaIcon'
import { MARKETING_COMPARISON } from '../../config/marketingCopy'
import { MarketingReveal } from './MarketingReveal'

function CellValue({ value }) {
  if (value === true) {
    return (
      <FaIcon
        icon="check"
        className="mx-auto text-[var(--lcm-primary,#2563eb)]"
        aria-label="Yes"
      />
    )
  }
  if (value === false) {
    return <span className="text-slate-400" aria-label="No">—</span>
  }
  return <span className="text-sm text-slate-700">{String(value)}</span>
}

export function MarketingComparisonTable() {
  const { columns, rows } = MARKETING_COMPARISON

  return (
    <section className="border-t border-[var(--lcm-border,#e2e8f0)] bg-[var(--lcm-bg,#f8fafc)]">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
        <MarketingReveal className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--lcm-danger,#dc2626)]">
            Compare
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Why NgenSaaS vs the alternatives
          </h2>
        </MarketingReveal>
        <div className="mt-10 overflow-x-auto">
          <table className="min-w-[720px] w-full border-collapse text-left text-sm">
            <caption className="sr-only">Feature comparison across tools freight desks use today</caption>
            <thead>
              <tr className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white">
                <th scope="col" className="min-w-[200px] px-4 py-3 font-semibold text-slate-900">
                  Capability
                </th>
                {columns.map((col) => (
                  <th
                    key={col}
                    scope="col"
                    className={`min-w-[120px] px-4 py-3 text-center font-semibold ${
                      col === 'NgenSaaS' ? 'text-[var(--lcm-primary,#2563eb)]' : 'text-slate-600'
                    }`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.label}
                  className="border-b border-[var(--lcm-border,#e2e8f0)] bg-white even:bg-[var(--lcm-bg,#f8fafc)]"
                >
                  <th scope="row" className="px-4 py-3 font-medium text-slate-800">
                    {row.label}
                  </th>
                  {row.values.map((v, i) => (
                    <td key={columns[i]} className="px-4 py-3 text-center">
                      <CellValue value={v} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
