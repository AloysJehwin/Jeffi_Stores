import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import OrderProfitCard from '@admin/app/(admin)/admin/orders/[id]/_components/OrderProfitCard'
import type { OrderProfit, ProfitLine } from '@/lib/orders/profit'

const line = (l: Partial<ProfitLine> = {}): ProfitLine => ({
  id: 'l1', name: 'Socket screw', productId: 'p1', quantity: 4, unit: 'pcs', pieces: 80, sales: 1000, cost: 500, profit: 500, margin: 0.5,
  parts: [{ pieces: 80, unitCost: 6.25, from: 'receipt', batch: 'LOT-A', serials: [], supplier: { id: 's1', name: 'Bolt House' }, receipt: { number: 'GRN-1', poId: 'po1', poNumber: 'PO-1' } }],
  suppliers: [], ...l,
})
const profit = (p: Partial<OrderProfit> = {}): OrderProfit => ({
  state: 'earned', currency: 'INR', totals: { sales: 1000, cost: 500, profit: 500, margin: 0.5 }, basis: 'receipt', estimate: false,
  lineCount: 1, costedLines: 1, delivery: 0, refunded: 0, costBack: 0, courierBill: null, lines: [line()], ...p,
})
const answer = (p: OrderProfit, canEditProducts = true) => ({ ok: true, status: 200, json: async () => ({ profit: p, canEditProducts }) })
const fetchMock = vi.fn()
const show = async (p: OrderProfit, canEdit = true) => {
  fetchMock.mockResolvedValue(answer(p, canEdit))
  render(<OrderProfitCard orderId="o1" />)
  await waitFor(() => expect(document.querySelector('.h-44')).toBeNull())
}
const details = () => fireEvent.click(screen.getByRole('button', { name: 'Show details' }))

describe('OrderProfitCard', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is small at first and says where the cost comes from', async () => {
    await show(profit())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/orders/o1/profit')
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText('Cost from the batches and serial numbers sold')).toBeInTheDocument()
    expect(screen.queryByText('Bolt House')).not.toBeInTheDocument()
  })

  it('opens to the lines, with the supplier and the receipt behind each cost', async () => {
    await show(profit({ delivery: 50, courierBill: 30 }))
    details()
    expect(screen.getByRole('link', { name: 'Bolt House' })).toHaveAttribute('href', '/admin/suppliers/s1/view')
    expect(screen.getByRole('link', { name: 'Receipt GRN-1 / PO-1' })).toHaveAttribute('href', '/admin/purchase-orders?tab=orders&po=po1')
    expect(screen.getByText(/80 × .*6\.25/)).toBeInTheDocument()
    expect(screen.getByText('Delivery charged')).toBeInTheDocument()
    expect(screen.getByText("Left after the courier's bill")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide details' }))
    expect(screen.queryByText('Bolt House')).not.toBeInTheDocument()
  })

  it('lists who else sells it, the best and the preferred one marked', async () => {
    const part = { pieces: 80, unitCost: 5, from: 'supplier' as const, batch: null, serials: [], supplier: { id: 's1', name: 'Bolt House' }, receipt: null }
    const option = { unitCost: 5, currency: 'INR', otherCurrency: false, preferred: false, best: false, profit: 600, margin: 0.6 }
    await show(profit({
      state: 'expected', basis: 'supplier', estimate: true,
      lines: [line({ parts: [part], suppliers: [
        { ...option, id: 's2', name: 'Nut Works', best: true }, { ...option, id: 's1', name: 'Bolt House', preferred: true },
        { ...option, id: 's3', name: 'Far East', currency: 'USD', otherCurrency: true, profit: null, margin: null },
        { ...option, id: 's4', name: 'New One', unitCost: null, profit: null, margin: null },
      ] })],
    }))
    expect(screen.getByText('Expected profit')).toBeInTheDocument()
    expect(screen.getByText("Estimate: the cost is a supplier's price")).toBeInTheDocument()
    details()
    expect(screen.getByText('Estimate at the price of Bolt House')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nut Works' }).closest('li')).toHaveTextContent('Best')
    expect(screen.getByRole('link', { name: 'Bolt House' }).closest('li')).toHaveTextContent('Preferred')
    expect(screen.getByRole('link', { name: 'Far East' }).closest('li')).toHaveTextContent('other currency, not compared')
    expect(screen.getByRole('link', { name: 'New One' }).closest('li')).toHaveTextContent('No price yet')
  })

  const none = line({ cost: null, profit: null, margin: null, parts: [{ pieces: 80, unitCost: null, from: null, batch: null, serials: [], supplier: null, receipt: null }] })

  it('without a buying price it shows no figures, and the way to type one for who may', async () => {
    await show(profit({ totals: null, basis: null, costedLines: 0, lines: [none] }))
    expect(screen.getByText('No buying price yet')).toBeInTheDocument()
    expect(screen.queryByText('Margin')).not.toBeInTheDocument()
    details()
    expect(screen.getByRole('link', { name: 'Add it' })).toHaveAttribute('href', '/admin/products/p1/edit')
  })

  it('keeps that link from who may not edit products', async () => {
    await show(profit({ costedLines: 1, lineCount: 2, lines: [line(), { ...none, id: 'l2' }] }), false)
    expect(screen.getByText('1 of 2 items have a buying price. The rest is not counted.')).toBeInTheDocument()
    details()
    expect(screen.queryByRole('link', { name: 'Add it' })).not.toBeInTheDocument()
  })

  it('a cancelled order earned nothing', async () => {
    await show(profit({ state: 'cancelled', totals: null }))
    expect(screen.getByText('The order was cancelled, so nothing was earned.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('is not there for who may not see money', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) })
    const { container } = render(<OrderProfitCard orderId="o1" />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('says so when it fails, and tries again', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(answer(profit()))
    render(<OrderProfitCard orderId="o1" />)
    await screen.findByText(/Couldn't load the profit/)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Cost of goods')).toBeInTheDocument()
  })
})
