import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react'
import PriceHistoryPanel from '@/components/admin/product-form/PriceHistoryPanel'
import { linesOf, savesOf, type PriceVersions, type VersionRow } from '@/lib/catalog/price-versions-shared'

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

const row = (at: string, kind: VersionRow['kind'], value: number | null, more: Partial<VersionRow> = {}): VersionRow => ({
  item: 'product', kind, scope: '', scope_name: null, currency: null, value, ex_tax: value == null ? null : value / 1.18, by: 'Asha', source: null, change_id: at, at, ...more,
})
const supplier = { scope: 's1', scope_name: 'Kumar Traders' }
const rows = [
  row('2026-11-01T00:00:00.000Z', 'mrp', 999),
  row('2026-11-01T00:00:00.000Z', 'selling', 749),
  row('2026-11-01T00:00:00.000Z', 'discount', 25, { ex_tax: null }),
  row('2026-11-01T00:00:00.000Z', 'supplier_cost', 400, supplier),
  row('2026-12-15T00:00:00.000Z', 'selling', 799),
  row('2026-12-15T00:00:00.000Z', 'discount', 20, { ex_tax: null }),
  row('2026-12-20T00:00:00.000Z', 'supplier_cost', 420, supplier),
]
const product = { key: 'product', variantId: null, subVariantId: null, variantName: null, subVariantName: null, active: true, changes: 3 }
const lines = linesOf(rows)
const versions: PriceVersions = { hasVariants: false, items: [product], item: 'product', lines, saves: savesOf(lines) }
const legal = {
  hasVariants: false,
  levels: [{ variantId: null, subVariantId: null, variantName: null, subVariantName: null, active: true, price: 799, priceExGst: null, mrp: 999, since: '2026-12-15T00:00:00.000Z', prior: { price: 739, priceExGst: null, since: null } }],
  changes: [],
}
const serve = (data: PriceVersions = versions) => {
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('price-history') ? legal : data)))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('PriceHistoryPanel', () => {
  it('waits until the pricing tab is open', () => {
    const fetchMock = serve()
    render(<PriceHistoryPanel productId="p1" active={false} />)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists every price with its last change, and the chosen one\'s versions, who changed it and the 30-day low', async () => {
    const fetchMock = serve()
    render(<PriceHistoryPanel productId="p1" />)
    expect(await screen.findByRole('button', { name: 'Selling price' })).toHaveAttribute('aria-pressed', 'true')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/price-versions', expect.anything())
    expect(screen.getAllByText('+6.7%').length).toBe(2)
    expect(screen.getAllByText('₹749.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Asha').length).toBe(2)
    expect(await screen.findByText('₹739.00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Buying price/ }))
    expect(screen.getByRole('heading', { name: 'Buying price, Kumar Traders' })).toBeInTheDocument()
    expect(screen.getAllByText('₹420.00').length).toBeGreaterThan(1)
    expect(screen.queryByRole('button', { name: 'Use the prices of this day again' })).toBeNull()
  })

  it('shows what each save changed, newest first', async () => {
    serve()
    render(<PriceHistoryPanel productId="p1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'All changes' }))
    const saves = screen.getAllByRole('list')
    expect(saves).toHaveLength(2)
    expect(saves[0]).toHaveTextContent('Buying price, Kumar Traders ₹400.00 → ₹420.00 (+5%)')
    expect(saves[1]).toHaveTextContent('Selling price ₹749.00 → ₹799.00 (+6.7%)')
    expect(saves[1]).toHaveTextContent('Discount 25% → 20% (-5%)')
  })

  it('hands an earlier day\'s prices to the form', async () => {
    serve()
    const onUse = vi.fn()
    render(<PriceHistoryPanel productId="p1" onUse={onUse} />)
    await screen.findByRole('button', { name: 'Selling price' })
    fireEvent.click(screen.getByRole('button', { name: 'Use the prices of this day again' }))
    const [item, kind, then] = onUse.mock.calls[0]
    expect([item.key, kind, then.selling.value, then.mrp.value, then.discount.value, then.cost]).toEqual(['product', 'selling', 749, 999, 25, null])
    expect(within(screen.getByRole('status')).getByText(/1 Nov 2026/)).toBeInTheDocument()
  })

  it('asks for the variant that is picked', async () => {
    const v = { ...product, key: 'v1', variantId: 'v1', variantName: 'Red' }
    const fetchMock = serve({ ...versions, hasVariants: true, items: [product, v] })
    render(<PriceHistoryPanel productId="p1" />)
    fireEvent.click(await screen.findByRole('combobox', { name: 'Item' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Red' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/price-versions?item=v1', expect.anything()))
  })

  it('says so when loading fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    render(<PriceHistoryPanel productId="p1" />)
    expect(await screen.findByText("Couldn't load the price history.")).toBeInTheDocument()
  })

  it('abroad speaks of the list price and shows the store\'s currency', async () => {
    region = GERMANY
    serve()
    const { container } = render(<PriceHistoryPanel productId="p1" />)
    await waitFor(() => expect(screen.getAllByText('€749.00').length).toBeGreaterThan(0))
    expect(screen.getByRole('button', { name: 'List price' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/MRP|₹/)
  })
})
