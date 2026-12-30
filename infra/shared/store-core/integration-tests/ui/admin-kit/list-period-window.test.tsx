// A list that reads only its last N days while no date is picked (stock ledger, logs) shows those days in the period
// bar, not "All time", and offers no All time it could not show.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/inventory',
}))

import { ListFilters } from '@/components/admin/kit/list-filters'
import { LEDGER_DEFAULT_DAYS, LEDGER_FIELDS } from '@/lib/filters/fields/inventory'

const bar = (windowDays?: number) =>
  render(<ListFilters entity="inventory.ledger" fields={LEDGER_FIELDS} views={false} share={false} windowDays={windowDays} />)

describe('the period bar of a list with a default window', () => {
  it('lights its own days, not All time', () => {
    bar(LEDGER_DEFAULT_DAYS)
    expect(screen.queryByText('All time')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps All time for a list that can show it', () => {
    bar()
    expect(screen.getAllByText('All time').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'false')
  })
})
