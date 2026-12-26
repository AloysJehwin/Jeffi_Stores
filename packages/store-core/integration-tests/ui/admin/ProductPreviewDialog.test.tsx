import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('@/contexts/AdminHostContext', () => ({ useAdminHost: () => null }))

import ProductPreviewDialog from '@/components/admin/product-preview/ProductPreviewDialog'
import { readerLocale } from '../../../tests/helpers/next-intl'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body } as Response)
let extra: Record<string, unknown> = {}

beforeEach(() => {
  extra = {}
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.startsWith('/api/admin/shelving/stock')
        ? json({ locations: [] })
        : url === '/api/admin/products/p1'
          ? json({ id: 'p1', name: 'Steel mug', sku: 'MUG-1', product_images: [], product_variants: [], ...extra })
          : url === '/api/admin/products/p2'
            ? json({ id: 'p2', name: 'Coffee', has_variants: true, base_price: '0.00', variant_min_price: '10.90', product_images: [], product_variants: [] })
            : json({ error: 'Not found' }, false)
    )
  )
})

describe('ProductPreviewDialog', () => {
  it('shows the seed, loads the product and offers Expand to its page', async () => {
    render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect((await screen.findAllByText('Steel mug')).length).toBeGreaterThan(0)
    expect(fetch).toHaveBeenCalledWith('/api/admin/products/p1')
    expect(screen.getByRole('link', { name: /Expand/ })).toHaveAttribute('href', '/admin/products/p1')
  })

  it('has no base price for a product with options: the lowest one stands above', async () => {
    region = GERMANY
    render(<ProductPreviewDialog product={{ id: 'p2', name: 'Coffee' }} onClose={() => {}} />)
    expect(await screen.findByText('From €10.90')).toBeInTheDocument()
    expect(screen.getByText('Base Price').nextElementSibling).toHaveTextContent('—')
  })

  it("writes an option's price as every other price: two decimals, abroad the reader's way", async () => {
    const sub = { id: 's1', sub_variant_name: 'Ground', price: '11.5', inventory_quantity: 1, is_active: true }
    const options = { has_variants: true, base_price: '0.00', variant_min_price: '10.90', product_variants: [
      { id: 'v1', variant_name: '250 g', price: '10.90', inventory_quantity: 4, is_active: true, sub_variants: [] },
      { id: 'v2', variant_name: '1 kg', price: '32.90', sub_variant_min_price: '11.5', inventory_quantity: 1, is_active: true, sub_variants: [sub] },
    ] }
    const prices = () => ['250 g', '1 kg', 'Ground'].map(name => screen.getByTitle(name).closest('tr')!.cells[2].textContent)
    const open = async () => {
      extra = options
      const { unmount } = render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
      await screen.findByTitle('250 g')
      return unmount
    }
    const unmount = await open()
    expect(prices()).toEqual(['Rs. 10.90', 'From Rs. 11.50', 'Rs. 11.50'])
    expect(screen.getByText('From Rs. 10.90')).toBeInTheDocument()
    unmount()
    region = GERMANY
    readerLocale('de')
    await open()
    expect(prices().map(p => p!.replace(/\u00a0/g, ' '))).toEqual(['10,90 €', 'From 11,50 €', '11,50 €'])
    readerLocale()
  })

  it('says when the product could not be loaded', async () => {
    render(<ProductPreviewDialog product={{ id: 'gone', name: 'Old mug' }} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('This product could not be loaded. It may have been deleted.')).toBeInTheDocument())
  })

  it('renders nothing without a product', () => {
    const { container } = render(<ProductPreviewDialog product={null} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the HSN code and GST rate in an Indian store only', async () => {
    const { unmount } = render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect(await screen.findByText(/^HSN/)).toBeInTheDocument()
    unmount()
    region = GERMANY
    render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect((await screen.findAllByText('Steel mug')).length).toBeGreaterThan(0)
    expect(screen.queryByText(/HSN|GST/)).toBeNull()
  })

  describe('selling units', () => {
    const unit = (over: Record<string, unknown> = {}) => ({
      variant_id: null, sub_variant_id: null, unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, display_label: null, min_qty: '1.0000', max_qty: null, qty_step: '1.0000', rules: [], ...over,
    })
    const variant = (id: string, over: Record<string, unknown> = {}) => ({ id, variant_name: `Size ${id}`, price: '23.60', inventory_quantity: 40, is_active: true, sub_variants: [], ...over })
    const open = async () => {
      render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
      await screen.findByText('Category')
    }
    const row = (name: string) => screen.getByTitle(name).closest('tr')!

    it('one set for all: under the price, with the pack\'s price and the piece\'s', async () => {
      extra = { base_price: '23.60', inventory_quantity: 240, product_units: [unit()] }
      await open()
      const block = screen.getByText('Selling Units').parentElement!
      expect(block).toHaveTextContent('Box of 10 pieces')
      expect(block).toHaveTextContent('₹236.00 per box · ₹23.60 per piece')
      expect(block).toHaveTextContent('In stock: 240 pieces = 24 boxes')
    })

    it('says nothing about a product sold by the piece, or a digital one', async () => {
      extra = { base_price: '23.60', product_units: [unit({ unit: 'pc', factor: '1.000000' })] }
      await open()
      expect(screen.queryByText('Selling Units')).toBeNull()
      expect(screen.queryByText('Piece')).toBeNull()
    })

    it('different: each variant names its own unit and what it costs', async () => {
      const sub = (id: string, price: string) => ({ id, sub_variant_name: `Pack ${id}`, price, inventory_quantity: 7, is_active: true })
      extra = {
        has_variants: true, variant_min_price: '5.00',
        product_variants: [variant('A'), variant('B'), variant('C', { sub_variant_min_price: '5.00', sub_variants: [sub('c1', '5.00'), sub('c2', '6.00')] })],
        product_units: [unit(), unit({ variant_id: 'B', unit: 'pc', factor: 1 })],
      }
      await open()
      expect(screen.getByText('Sold in different units: see the variants below')).toBeInTheDocument()
      expect(row('Size A')).toHaveTextContent('Size ABox of 10 pieces')
      expect(row('Size A')).toHaveTextContent('₹236.00 per box')
      expect(row('Size A')).toHaveTextContent('40= 4 boxes')
      expect(row('Size B')).toHaveTextContent('Size BPiece')
      expect(row('Size B')).not.toHaveTextContent('per')
      expect(row('Size C')).toHaveTextContent('Box of 10 pieces')
      expect(row('Size C')).toHaveTextContent('From ₹50.00 per box')
      expect(row('Pack c2')).not.toHaveTextContent('Box of 10 pieces')
      expect(row('Pack c2')).toHaveTextContent('₹60.00 per box')
      expect(row('Pack c2')).toHaveTextContent('7less than 1 box')
    })

    it('the same everywhere but at different prices: the rows add the pack\'s price, abroad in its currency', async () => {
      region = GERMANY
      extra = { has_variants: true, variant_min_price: '2.50', product_variants: [variant('A', { price: '2.50' }), variant('B', { price: '3.00' })], product_units: [unit()] }
      await open()
      expect(screen.getByText('Selling Units').parentElement).toHaveTextContent('From €25.00 per box · €2.50 per piece')
      expect(row('Size B')).toHaveTextContent('€30.00 per box')
      expect(row('Size B')).not.toHaveTextContent('Box of 10 pieces')
    })
  })
})
