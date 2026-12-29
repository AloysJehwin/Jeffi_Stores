import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Under reduced motion the rows show at once.
vi.mock('motion/react', async importOriginal => ({ ...(await importOriginal<typeof import('motion/react')>()), useReducedMotion: () => true }))

import Invoices, { type InvoiceRow } from '@controller/app/(ecom)/ecom/dashboard/billing/Invoices'

const row = (o: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: 'i1', kind: 'subscription', number: 'JC/26-27/014', view_url: 'https://docs.test/d/1', total_inr: '2235', issued_at: '2026-12-20T10:00:00Z', ...o,
})

describe('Invoices', () => {
  it('lists rupee invoices as before', () => {
    render(<Invoices rows={[row()]} />)
    expect(screen.getAllByText('JC/26-27/014').length).toBeGreaterThan(0)
    expect(screen.getAllByText('₹2,235.00').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'View' })[0]).toHaveAttribute('href', 'https://docs.test/d/1')
    expect(screen.queryByText(/letter of undertaking/)).toBeNull()
  })

  it("shows an invoice in the store's own currency in it", () => {
    render(<Invoices rows={[row({ kind: 'wallet_topup', currency: 'USD', total: '46.98', total_inr: '3946.32' })]} />)
    expect(screen.getAllByText('$46.98').length).toBeGreaterThan(0)
    expect(screen.queryByText(/₹/)).toBeNull()
  })

  it('shows an invoice held for want of a letter of undertaking, and why', () => {
    render(<Invoices rows={[row({ number: null, view_url: null, error: 'lut_missing', currency: 'EUR', total: '42.99' })]} />)
    expect(screen.getAllByText('Not issued yet').length).toBeGreaterThan(0)
    expect(screen.getByText(/letter of undertaking for exports, which is not on file yet/)).toBeInTheDocument()
    expect(screen.getAllByText('€42.99').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'View' })).toBeNull()
  })

  it('says so when there are none', () => {
    render(<Invoices rows={[]} />)
    expect(screen.getByText('Your tax invoices show here after your first payment.')).toBeInTheDocument()
  })
})
