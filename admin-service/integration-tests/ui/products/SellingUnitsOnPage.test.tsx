// Where the product's page says its selling units: once near the top when every variant has the same, else on each variant's line.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/admin/products/p1/view', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => null }))
vi.mock('@/lib/client/agent-events', () => ({ useAgentChanges: () => {} }))
const { none, base } = vi.hoisted(() => ({ none: () => null, base: '@admin/app/(admin)/admin/products/[id]/view/_components' }))
vi.mock('@/components/admin/DraftConfirmModal', () => ({ default: none }))
vi.mock('@/components/admin/ProductStockMovements', () => ({ default: none }))
vi.mock('@/components/admin/barcodes/ProductBarcodesCard', () => ({ default: none }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: none }))
vi.mock('@/components/media/ProductMediaGallery', () => ({ default: none }))
vi.mock('@/components/media/MediaItemView', () => ({ DocumentList: none }))
vi.mock(`${base}/ProductHeader`, () => ({ ProductHeader: ({ p }: any) => <h1>{p.name}</h1> }))
vi.mock(`${base}/SupplierDetailsCard`, () => ({ SupplierDetailsCard: none }))
vi.mock(`${base}/ai`, () => ({ AiIntelligenceCard: none, AiEnrichmentDialog: none }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import ProductViewClient from '@admin/app/(admin)/admin/products/[id]/view/ProductViewClient'

const unit = (over: Record<string, unknown> = {}) => ({
  id: `u-${over.sub_variant_id ?? over.variant_id ?? 'p'}-${over.unit ?? 'box'}`, variant_id: null, sub_variant_id: null, unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, display_label: null,
  min_qty: '1.0000', max_qty: null, qty_step: '1.0000', is_purchase_default: false, price_override: null, conversion_meta: null, rules: [], ...over,
})
const variant = (id: string, over: Record<string, unknown> = {}) => ({ id, variant_name: `Size ${id}`, sku: id, price: '23.60', inventory_quantity: 240, is_active: true, stock_status: 'In Stock', variant_images: [], sub_variants: [], ...over })
const product = (over: Record<string, unknown>) => ({
  id: 'p1', name: 'Bolt', is_active: true, has_variants: true, base_price: '23.60', variant_min_price: '23.60', inventory_quantity: 245, media: [], product_images: [], specifications: {}, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-02-01T00:00:00Z', ...over,
})
const fetchMock = vi.fn()
async function show(over: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => ({ ok: true, status: 200, json: async () => (url === '/api/admin/products/p1?view=1' ? product(over) : {}) }))
  const { container } = render(asAdmin(<ProductViewClient id="p1" hasInventory={false} />))
  await screen.findByText('Bolt')
  return container
}
const section = () => screen.queryByRole('heading', { name: 'Selling Units' })?.closest('section') ?? null
const row = (name: string) => screen.getByText(name).closest('tr')!
const cell = (name: string, label = 'Selling Units') => row(name).querySelector(`td[data-label="${label}"]`)
const lines = (el: Element | null) => [...(el?.querySelectorAll('p') ?? [])].map(p => p.textContent)

beforeEach(() => {
  region = undefined
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('selling units on the product page', () => {
  it('no variants: open in the main part, before the details, with price and stock, from the one answer of the page', async () => {
    await show({ has_variants: false, product_variants: [], product_units: [unit(), unit({ unit: 'pc', factor: '1', is_base: false })] })
    const card = section()!
    expect(card).toHaveTextContent('Box of 10 pieces')
    expect(card).toHaveTextContent('₹236.00 per box · ₹23.60 per piece')
    expect(card).toHaveTextContent('In stock: 245 pieces = 24 boxes and 5 pieces')
    expect(card).not.toHaveTextContent(/variant|From/)
    expect(card.compareDocumentPosition(screen.getByRole('button', { name: 'Details' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('units'))).toEqual([])
  })

  it('all the same, one of them typed twice: said once for all, the table only turns price and stock into boxes', async () => {
    await show({
      product_variants: [variant('A'), variant('B', { price: '30.00', inventory_quantity: 4, is_active: false }), variant('C', { inventory_quantity: 0 })],
      product_units: [unit(), unit({ variant_id: 'B', factor: 10, display_label: '' })],
    })
    expect(section()).toHaveTextContent('Same for all 3 variants')
    expect(section()).toHaveTextContent('From ₹236.00 per box · ₹23.60 per piece')
    expect(section()).not.toHaveTextContent('In stock')
    expect(cell('Size A')).toBeNull()
    expect(cell('Size A', 'Price (incl. GST)')).toHaveTextContent('₹23.60₹236.00 per box')
    expect(cell('Size B', 'Price (incl. GST)')).toHaveTextContent('₹30.00₹300.00 per box')
    expect(['A', 'B', 'C'].map(v => cell(`Size ${v}`, 'Inventory')!.textContent)).toEqual(['240= 24 boxes', '4less than 1 box', '0'])
    expect(screen.queryByText(/Sold in different units/)).toBeNull()
  })

  it('different: one line at the top, each variant says its own and which ones take the product\'s', async () => {
    await show({
      product_variants: [variant('A'), variant('B'), variant('C', { price: '100.00' })],
      product_units: [
        unit(),
        unit({ variant_id: 'B', unit: 'pc', factor: 1 }),
        unit({ variant_id: 'C', unit: 'sheet', factor: '2.88', dimension: 'area', min_qty: 2, conversion_meta: { custom_unit: true, dim_unit: 'm', length: 1.2, width: 2.4 } }),
      ],
    })
    expect(section()).toBeNull()
    expect(screen.getByText('Sold in different units: see the variants below')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Selling Units' })).toBeInTheDocument()
    expect(lines(cell('Size A'))).toEqual(['Box of 10 pieces', '₹236.00 per box', 'inherited from product'])
    expect(lines(cell('Size B'))).toEqual(['Piece'])
    expect(lines(cell('Size C'))).toEqual(['Sheet 1.2 × 2.4 m (2.88 m²)', '₹288.00 per sheet · At least 2 sheets'])
    // A cell of its own on a phone too, where the row is a card and the label its name.
    expect(cell('Size A')!.className).not.toMatch(/hidden/)
  })

  it('sub-variants that share a set: the variant says it once; others each say their own', async () => {
    const sub = (id: string, over = {}) => ({ id, sub_variant_name: `Pack ${id}`, price: '5.00', inventory_quantity: 50, is_active: true, ...over })
    await show({
      product_variants: [
        variant('A', { sub_variant_type_on: true, sub_variant_min_price: '5.00', sub_variant_inventory_total: 100, sub_variants: [sub('a1'), sub('a2', { price: '6.00' })] }),
        variant('B', { sub_variant_type_on: true, sub_variants: [sub('b1'), sub('b2')] }),
      ],
      product_units: [unit(), unit({ variant_id: 'B', unit: 'pack', factor: 5 }), unit({ variant_id: 'B', sub_variant_id: 'b2', unit: 'pair', factor: 2 })],
    })
    expect(lines(row(/Size A/ as any).querySelector('td[data-label="Selling Units"]'))).toEqual(['Box of 10 pieces', 'From ₹50.00 per box', 'inherited from product'])
    expect(cell('↳ Pack a1')!.textContent).toBe('')
    expect(cell('↳ Pack a2', 'Price (incl. GST)')!.textContent).toBe('₹6.00₹60.00 per box')
    expect(row(/Size B/ as any).querySelector('td[data-label="Selling Units"]')).toHaveTextContent('see sub-variants')
    expect(lines(cell('↳ Pack b1'))).toEqual(['Pack of 5 pieces', '₹25.00 per pack', 'inherited from variant'])
    expect(lines(cell('↳ Pack b2'))).toEqual(['Pair (2 pieces)', '₹10.00 per pair'])
    expect(cell('↳ Pack b1', 'Inventory')).toHaveTextContent('50= 10 packs')
    // The total of several sub-variants isn't turned into packs.
    expect(row(/Size A/ as any).querySelector('td[data-label="Inventory"]')!.textContent).toBe('100')
  })

  it("abroad: the store's currency", async () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    await show({ product_variants: [variant('A'), variant('B')], product_units: [unit()] })
    expect(within(section()!).getByText('€236.00 per box', { exact: false })).toHaveTextContent('€236.00 per box · €23.60 per piece')
    expect(cell('Size A', 'Price')!.textContent).toBe('€23.60')
  })

  it('a digital product has no units to show; a product without any says so', async () => {
    const first = await show({ has_variants: false, is_digital: true, product_units: [] })
    expect(section()).toBeNull()
    expect(first).not.toHaveTextContent('selling unit')
  })

  it('says when no unit is configured', async () => {
    await show({ has_variants: false, product_units: [] })
    expect(section()).toHaveTextContent('No selling unit configured.')
  })
})
