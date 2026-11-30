import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { StoreProfitCard } from '@controller/app/(controller)/controller/billing/_components/profitability/StoreProfitCard'
import { STORE_A, STORE_B, period, storeRows } from './fixtures'

describe('StoreProfitCard', () => {
  it('links each store to its own breakdown with the period kept', () => {
    render(<StoreProfitCard rows={storeRows} period={period} />)
    expect(screen.getByText('Profit by store')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Halo Audio' })).toHaveAttribute('href', `/billing/profitability?tenant=${STORE_A}&from=2026-11-01&to=2026-11-07`)
    expect(screen.getByRole('link', { name: 'Glass Mint' })).toHaveAttribute('href', `/billing/profitability?tenant=${STORE_B}&from=2026-11-01&to=2026-11-07`)
  })

  it('shows income, spend by kind, profit and margin for a profitable store', () => {
    render(<StoreProfitCard rows={storeRows} period={period} />)
    const row = within(screen.getByRole('link', { name: 'Halo Audio' }).closest('tr') as HTMLElement)
    for (const v of ['Rs 10,000', 'Rs 1,000', 'Rs 2,000', 'Rs 500', 'Rs 0', 'Rs 3,500', 'Rs 6,500', '65%']) expect(row.getAllByText(v).length).toBeGreaterThan(0)
  })

  it('shows the payment fees in their own column', () => {
    render(<StoreProfitCard rows={storeRows} period={period} />)
    expect(screen.getByRole('columnheader', { name: 'Fees' })).toBeInTheDocument()
    const loss = within(screen.getByRole('link', { name: 'Glass Mint' }).closest('tr') as HTMLElement)
    expect(loss.getByText('Rs 250')).toBeInTheDocument()
  })

  it('counts a missing fees figure as zero', () => {
    render(<StoreProfitCard rows={[{ ...storeRows[0], fees: undefined } as unknown as (typeof storeRows)[number]]} period={period} />)
    expect(screen.getAllByText('Rs 0').length).toBeGreaterThanOrEqual(2)
  })

  it('marks a loss-making store with a minus and the red tone', () => {
    render(<StoreProfitCard rows={storeRows} period={period} />)
    const loss = screen.getByText('−Rs 4,750')
    expect(loss).toHaveClass('text-red-600')
    expect(screen.getByText('Rs 6,500')).not.toHaveClass('text-red-600')
  })

  it('shows a dash for a margin it could not compute', () => {
    render(<StoreProfitCard rows={[{ ...storeRows[0], margin: null }]} period={period} />)
    expect(screen.getByText('–')).toBeInTheDocument()
  })

  it('shows the empty state without rows', () => {
    render(<StoreProfitCard rows={[]} period={period} />)
    expect(screen.getByText('No store was billed or cost anything in this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
})
