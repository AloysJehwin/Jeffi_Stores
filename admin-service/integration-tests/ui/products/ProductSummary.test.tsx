// The top of the product's page: its price, its stock and where that lies, what it is.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import { ProductSummary } from '@admin/app/(admin)/admin/products/[id]/view/_components/ProductSummary'

const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const shelf = (code: string, quantity: number | string, variant_id: string | null = null, sub_variant_id: string | null = null) => ({ location_display_code: code, quantity: quantity as number, variant_id, sub_variant_id })
const ready = (rows: ReturnType<typeof shelf>[]) => ({ rows, state: 'ready' as const })

beforeEach(() => {
  region = undefined
})

describe('the summary of a product', () => {
  it('names the lowest price of a product with options, whose own price is 0', () => {
    const { unmount } = render(<ProductSummary p={{ id: 'p1', has_variants: true, base_price: '0.00', variant_min_price: '10.90' }} />)
    expect(valueOf('Selling Price')).toBe('From ₹10.90')
    unmount()
    render(<ProductSummary p={{ id: 'p2', has_variants: false, base_price: '3.50', variant_min_price: null }} />)
    expect(valueOf('Selling Price')).toBe('₹3.50')
  })

  it('says the MRP with what is off it and, in India, the price without GST', () => {
    render(<ProductSummary p={{ id: 'p1', base_price: '80', mrp: '100', price_ex_gst: '67.80' }} />)
    expect(screen.getByText(/MRP ₹100\.00/)).toHaveTextContent('MRP ₹100.00 · 20% off')
    expect(screen.getByText('₹67.80 ex GST')).toBeInTheDocument()
  })

  it("abroad: a list price in the store's currency and no GST", () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    render(<ProductSummary p={{ id: 'p1', base_price: '80', mrp: '100', price_ex_gst: '67.80' }} />)
    expect(valueOf('Selling Price')).toBe('€80.00')
    expect(screen.getByText(/List price €100\.00/)).toBeInTheDocument()
    expect(screen.queryByText(/GST/)).toBeNull()
  })

  it('colours the stock and says its state; with variants, how many are listed online', () => {
    const { unmount } = render(<ProductSummary p={{ id: 'p1', inventory_quantity: 3, stock_status: 'Low Stock' }} />)
    expect(valueOf('Inventory Stock')).toBe('3')
    expect(screen.getByText('3')).toHaveClass('text-orange-600')
    expect(screen.getByText('Low Stock')).toBeInTheDocument()
    unmount()
    render(<ProductSummary p={{ id: 'p1', has_variants: true, inventory_quantity: 9, variant_inventory_total: 0, variant_stock_total: 4 }} />)
    expect(screen.getByText('0')).toHaveClass('text-red-600')
    expect(screen.getByText('4 listed online')).toBeInTheDocument()
  })

  it('counts the pieces on shelves, each shelf once, and what still waits for one', () => {
    const p = { id: 'p1', has_variants: true, variant_inventory_total: 245, product_variants: [{ id: 'v1', inventory_quantity: 165 }, { id: 'v2', inventory_quantity: '80' }] }
    render(<ProductSummary p={p} shelf={ready([shelf('A-1', 120, 'v1'), shelf('A-1', '30', 'v2'), shelf('B-2', 50, 'v2')])} />)
    expect(valueOf('On shelves')).toBe('200')
    expect(screen.getByText('45 not placed yet')).toBeInTheDocument()
    // The shelves stand with their figure, not across the card.
    expect(screen.getByText('A-1').closest('div.min-w-0')).toHaveTextContent('On shelves')
    expect(screen.getByText('A-1').closest('span.inline-flex')).toHaveTextContent('A-1·150')
    expect(screen.getAllByText(/^[AB]-\d$/)).toHaveLength(2)
  })

  it('says when all is on shelves, nothing while the shelves are read, and so when they could not be', () => {
    const p = { id: 'p1', inventory_quantity: 10 }
    const { rerender } = render(<ProductSummary p={p} shelf={ready([shelf('A-1', 10)])} />)
    expect(screen.getByText('All placed')).toBeInTheDocument()
    rerender(<ProductSummary p={p} shelf={{ rows: [], state: 'loading' }} />)
    expect(valueOf('On shelves')).toBe('')
    expect(screen.queryByText(/placed/)).toBeNull()
    expect(screen.queryByText('Could not load this')).toBeNull()
    rerender(<ProductSummary p={p} shelf={{ rows: [], state: 'failed' }} />)
    expect(valueOf('On shelves')).toBe('—')
    expect(screen.queryByText(/placed/)).toBeNull()
    expect(screen.getByText('Could not load this')).toBeInTheDocument()
    rerender(<ProductSummary p={p} />)
    expect(screen.queryByText('On shelves')).toBeNull()
  })

  it('warns when the shelves hold more than the stock, instead of saying all is placed', () => {
    render(<ProductSummary p={{ id: 'p1', inventory_quantity: 10 }} shelf={ready([shelf('A-1', 12)])} />)
    expect(screen.getByText('Shelves hold 2 more than the stock')).toHaveClass('text-orange-600')
    expect(screen.queryByText('All placed')).toBeNull()
  })

  it('weighs each option and sub-option on its own: one not placed, another over its stock', () => {
    const p = {
      id: 'p1', has_variants: true, variant_inventory_total: 20,
      product_variants: [
        { id: 'v1', inventory_quantity: 10 },
        { id: 'v2', inventory_quantity: 0 },
        { id: 'v3', sub_variant_type_on: true, sub_variants: [{ id: 's1', inventory_quantity: 5 }, { id: 's2', inventory_quantity: 5 }] },
      ],
    }
    render(<ProductSummary p={p} shelf={ready([shelf('A-1', 10, 'v2'), shelf('A-2', 5, 'v3', 's1')])} />)
    expect(screen.getByText('Shelves hold 10 more than the stock · 15 not placed yet')).toBeInTheDocument()
  })

  it('counts a measured stock to the thousandth: 0.7 kg and 0.1 kg on shelves is all of 0.8 kg', () => {
    render(<ProductSummary p={{ id: 'p1', inventory_quantity: '0.800' }} shelf={ready([shelf('A-1', 0.7), shelf('B-2', 0.1)])} />)
    expect(screen.getByText('All placed')).toHaveClass('text-green-600')
  })

  it("says what it is in the form's words and leaves out what is not set", () => {
    const { unmount } = render(<ProductSummary p={{ id: 'p1', categories: { name: 'Drills' }, brands: { name: 'Acme' }, condition: 'open_box' }} />)
    expect(valueOf('Category')).toBe('Drills')
    expect(valueOf('Brand')).toBe('Acme')
    expect(valueOf('Condition')).toBe('Open Box')
    unmount()
    render(<ProductSummary p={{ id: 'p1', categories: { name: 'Drills' }, condition: null }} />)
    expect(screen.queryByText('Condition')).toBeNull()
    expect(screen.queryByText('Brand')).toBeNull()
  })

  it('shows featured and the handling warnings under the facts', () => {
    const { unmount } = render(<ProductSummary p={{ id: 'p1', is_featured: true, fragile: true }} />)
    expect(screen.getByText('Featured')).toBeInTheDocument()
    expect(screen.getByText('FRAGILE')).toBeInTheDocument()
    unmount()
    render(<ProductSummary p={{ id: 'p1' }} />)
    expect(screen.queryByText('Featured')).toBeNull()
  })
})
