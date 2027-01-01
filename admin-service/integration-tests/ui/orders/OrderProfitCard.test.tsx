import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import OrderProfitCard from '@admin/app/(admin)/admin/orders/[id]/_components/OrderProfitCard'
import OrderProfitDialog from '@admin/app/(admin)/admin/orders/[id]/_components/OrderProfitDialog'
import type { OrderProfit, ProfitLine } from '@/lib/orders/profit'

const line = (l: Partial<ProfitLine> = {}): ProfitLine => ({
  id: 'l1', name: 'Socket screw', productId: 'p1', quantity: 4, unit: 'packet', pieces: 80, charged: 1280, discount: 100, tax: 180, sales: 1000, cost: 500, profit: 500, margin: 0.5,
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

  it('goods the store makes itself: no cost, the whole price is profit, and no supplier to buy from', async () => {
    const own = { cost: 0, profit: 1000, margin: 1 }
    await show(profit({ basis: 'own', totals: { sales: 1000, ...own }, lines: [line({ ...own, parts: [{ pieces: 80, unitCost: 0, from: 'own', batch: null, serials: [], supplier: null, receipt: null }] })] }))
    expect(screen.getByText('100%')).toBeInTheDocument()
    expect(screen.getByText('Made by us: no buying price, so all of it is profit')).toBeInTheDocument()
    details()
    const popup = within(screen.getByRole('dialog', { name: 'Profit per product' }))
    expect(popup.getByRole('rowheader', { name: 'Profit' }).closest('tr')!.textContent).toMatch(/1,000\.00/)
    expect(popup.queryByText(/Add a buying price|No buying price yet/)).toBeNull()
    expect(popup.getByRole('rowheader', { name: 'Cost of goods' }).closest('tr')!.textContent).not.toContain('-')
    expect(popup.getByText('Made by us').closest('li')!.textContent).toBe('Made by us')
  })

  it('opens a pop-up that works out each product, for one piece and for all of them', async () => {
    await show(profit())
    details()
    const popup = within(screen.getByRole('dialog', { name: 'Profit per product' }))
    expect(popup.getByText('4 packs (80 pieces)')).toBeInTheDocument()
    const row = (name: string) => popup.getByRole('rowheader', { name }).closest('tr')!.textContent
    expect(popup.getByRole('columnheader', { name: 'Per piece' })).toBeInTheDocument()
    expect(row('Price on the order')).toMatch(/16\.00.*1,280\.00/)
    expect(row('Discount')).toMatch(/-.*1\.25.*-.*100\.00/)
    expect(row('Tax in the price')).toMatch(/-.*2\.25.*-.*180\.00/)
    expect(row('Sold for, without tax')).toMatch(/12\.50.*1,000\.00/)
    expect(row('Cost of goods')).toMatch(/-.*6\.25.*-.*500\.00/)
    expect(row('Profit')).toMatch(/6\.25.*500\.00/)
  })

  it('a single piece has one column, a measured product its own unit, and a loss is red', () => {
    const { rerender } = render(<OrderProfitDialog profit={profit({ lines: [line({ quantity: 1, unit: 'pcs', pieces: 1, discount: 0, tax: 0, profit: -20 })] })} canEditProducts open onClose={() => {}} />)
    expect(screen.getByText('1 piece')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Per piece' })).not.toBeInTheDocument()
    expect(screen.queryByRole('rowheader', { name: 'Price on the order' })).not.toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Profit' }).closest('tr')!.className).toContain('red')
    rerender(<OrderProfitDialog profit={profit({ lines: [line({ quantity: 2.5, unit: 'kg', pieces: 2.5 })] })} canEditProducts open onClose={() => {}} />)
    expect(screen.getByText('2.5 kg')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Per kg' })).toBeInTheDocument()
  })

  it('names the supplier and the receipt behind each cost, and closes', async () => {
    await show(profit({ delivery: 50, courierBill: 30 }))
    details()
    expect(screen.getByRole('link', { name: 'Bolt House' })).toHaveAttribute('href', '/admin/suppliers/s1/view')
    expect(screen.getByRole('link', { name: 'Receipt GRN-1 / PO-1' })).toHaveAttribute('href', '/admin/purchase-orders?tab=orders&po=po1')
    expect(screen.getByText(/80 × .*6\.25/)).toBeInTheDocument()
    expect(screen.getByText('Delivery charged')).toBeInTheDocument()
    expect(screen.getByText("Left after the courier's bill")).toBeInTheDocument()
    expect(screen.getByText('The whole order')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByText('Bolt House')).not.toBeInTheDocument())
  })

  it('lists who else sells it, the best and the preferred one marked', async () => {
    const part = { pieces: 80, unitCost: 5, from: 'supplier' as const, batch: null, serials: [], supplier: { id: 's1', name: 'Bolt House' }, receipt: null }
    const option = { unitCost: 5, currency: 'INR', otherCurrency: false, listPrice: null, discountPct: null, preferred: false, best: false, profit: 600, margin: 0.6 }
    await show(profit({
      state: 'expected', basis: 'supplier', estimate: true,
      lines: [line({ parts: [part], suppliers: [
        { ...option, id: 's2', name: 'Nut Works', best: true, listPrice: 10, discountPct: 50 }, { ...option, id: 's1', name: 'Bolt House', preferred: true },
        { ...option, id: 's3', name: 'Far East', currency: 'USD', otherCurrency: true, profit: null, margin: null },
        { ...option, id: 's4', name: 'New One', unitCost: null, profit: null, margin: null },
      ] })],
    }))
    expect(screen.getByText('Expected profit')).toBeInTheDocument()
    expect(screen.getByText("Estimate: the cost is a supplier's price")).toBeInTheDocument()
    details()
    expect(screen.getByText('Estimate at the price of Bolt House')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nut Works' }).closest('li')).toHaveTextContent('Best')
    expect(screen.getByRole('link', { name: 'Nut Works' }).closest('li')).toHaveTextContent(/List price .*10\.00, 50% off/)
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
    expect(screen.getByRole('link', { name: 'Add it' })).toHaveAttribute('href', '/admin/products/p1/view')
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
