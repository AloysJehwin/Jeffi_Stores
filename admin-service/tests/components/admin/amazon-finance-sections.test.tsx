import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import AmazonFinanceSections from '@admin/app/(admin)/admin/amazon/_components/AmazonFinanceSections'

const order = (o: Record<string, unknown>) => ({ posted_at: '2026-12-01T05:00:00Z', sales: '1000', fees: '-120', tax_withheld: '-10', other: '0', net: '870', deferred_count: '0', transaction_count: '1', ...o })

afterEach(cleanup)

describe('AmazonFinanceSections', () => {
  it('shows the open balance and whether each order is released or deferred', () => {
    render(
      <AmazonFinanceSections
        d={{
          groups: [{ group_id: 'g1', processing_status: 'Open', original_total: '1200.50' }],
          orders: [order({ amazon_order_id: '403-1' }), order({ amazon_order_id: '403-2', deferred_count: '1', transaction_count: '2' })],
        }}
      />
    )
    expect(screen.getByText('1 open payout period')).toBeTruthy()
    expect(screen.getAllByText('₹1,200.50').length).toBe(2)
    expect(screen.getByText('403-1')).toBeTruthy()
    expect(screen.getByText('Released')).toBeTruthy()
    expect(screen.getByText('Partly deferred')).toBeTruthy()
  })

  it('has empty states before anything is collected', () => {
    render(<AmazonFinanceSections d={undefined} />)
    expect(screen.getByText('No payout periods yet. Collect reports (top right).')).toBeTruthy()
    expect(screen.getByText('No transactions yet. Collect reports (top right).')).toBeTruthy()
  })
})
