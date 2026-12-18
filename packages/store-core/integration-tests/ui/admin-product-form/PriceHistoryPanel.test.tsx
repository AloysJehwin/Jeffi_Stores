import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import PriceHistoryPanel from '@/components/admin/product-form/PriceHistoryPanel'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const history = {
  hasVariants: false,
  levels: [{ variantId: null, subVariantId: null, variantName: null, subVariantName: null, active: true, price: 799, mrp: 999, since: '2026-12-15T00:00:00.000Z', prior: { price: 749, priceExGst: null, since: null } }],
  changes: [
    { variantId: null, subVariantId: null, price: 749, mrp: 999, recordedAt: '2026-12-01T00:00:00.000Z' },
    { variantId: null, subVariantId: null, price: 799, mrp: 999, recordedAt: '2026-12-15T00:00:00.000Z' },
  ],
}

describe('PriceHistoryPanel', () => {
  it('waits until the pricing tab is open', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<PriceHistoryPanel productId="p1" active={false} />)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the current price, the 30-day low and the changes', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(history)))
    vi.stubGlobal('fetch', fetchMock)
    render(<PriceHistoryPanel productId="p1" active />)
    await waitFor(() => expect(screen.getAllByText(/749/).length).toBeGreaterThan(0))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/price-history', expect.anything())
    expect(screen.getAllByText(/799/).length).toBeGreaterThan(1)
  })

  it('says so when loading fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    render(<PriceHistoryPanel productId="p1" active />)
    await waitFor(() => expect(screen.getByText("Couldn't load the price history.")).toBeInTheDocument())
  })
})
