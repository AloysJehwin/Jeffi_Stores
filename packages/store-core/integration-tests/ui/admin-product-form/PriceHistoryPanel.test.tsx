import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import PriceHistoryPanel from '@/components/admin/product-form/PriceHistoryPanel'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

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

  it('abroad speaks of the list price and shows the store\'s currency', async () => {
    region = GERMANY
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(history))))
    const { container } = render(<PriceHistoryPanel productId="p1" active />)
    await waitFor(() => expect(screen.getAllByText('€749.00').length).toBeGreaterThan(0))
    expect(screen.getAllByText('List price').length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/MRP|₹/)
  })
})
