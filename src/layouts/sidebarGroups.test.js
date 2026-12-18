import { describe, expect, it } from 'vitest'
import { groupNavItems } from './sidebarNav'

const item = (to) => ({ to })

describe('groupNavItems', () => {
  it('keeps work order and drops groups with no visible items', () => {
    const { groups, footer } = groupNavItems(
      ['/help', '/invoices', '/dashboard', '/enquiries', '/settings', '/automation/inbox'].map(item),
    )
    expect(groups.map((g) => g.id)).toEqual(['home', 'sales', 'admin'])
    expect(groups[1].items.map((i) => i.to)).toEqual(['/automation/inbox', '/enquiries', '/invoices'])
    expect(footer.map((i) => i.to)).toEqual(['/help'])
  })

  it('shows only what the role can already see', () => {
    const { groups } = groupNavItems(['/dashboard', '/enquiries', '/recently-deleted'].map(item))
    expect(groups.map((g) => [g.id, g.items.length])).toEqual([
      ['home', 1],
      ['sales', 1],
      ['admin', 1],
    ])
  })
})
