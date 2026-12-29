import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/barcodes/ProductBarcodesCard', () => ({ default: ({ productId }: any) => <div>barcodes:{productId}</div> }))

import { DetailSections } from '@admin/app/(admin)/admin/products/[id]/view/_components/DetailSections'

const product = {
  id: 'p1', inventory_quantity: 3, condition: 'open_box', stock_status: 'Low Stock', package_type: 'flat_poly_auto', shipping_class: 'cold_chain',
  tax_class: 'reduced', warranty_months: 12, warranty_type: 'manufacturer', target_gender: 'unisex',
}
const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const openCard = (title: string) => fireEvent.click(screen.getByRole('button', { name: title }))
const titles = () => screen.getAllByRole('button').map(b => b.textContent)
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('the groups of a product', () => {
  it('stand in one order, all closed, and leave out the ones with nothing to say', () => {
    const full = {
      id: 'p1', description: 'Long', short_description: 'Short', specifications: { Voltage: '18V' }, is_subscription: true, model_number: 'M1', weight: 2,
      manufacturer_name: 'Maker', care_instructions: 'Dry', faqs: [{ id: 'f1', question: 'Q', answer: 'A' }], internal_notes: 'n',
    }
    const { unmount } = render(<DetailSections p={full} variants={[]}><p>page-groups</p></DetailSections>)
    expect(titles()).toEqual([
      'Description', 'Specifications', 'Details', 'Barcodes', 'Pricing & Finance', 'Subscription', 'Commercial', 'Shipping', 'Physical & Compliance',
      'Legal Metrology', 'Usage & Care', 'FAQs (1)', 'SEO & Audience', 'Lifecycle & Merchandising', 'Internal',
    ])
    expect(screen.getAllByRole('button').every(b => b.getAttribute('aria-expanded') === 'false')).toBe(true)
    // What the page adds (suppliers, AI) comes after the product's own groups, before the store's notes.
    expect(follows(screen.getByRole('button', { name: 'Lifecycle & Merchandising' }), screen.getByText('page-groups'))).toBe(true)
    expect(follows(screen.getByText('page-groups'), screen.getByRole('button', { name: 'Internal' }))).toBe(true)
    unmount()
    render(<DetailSections p={{ id: 'p2' }} variants={[]} />)
    expect(titles()).toEqual(['Details', 'Barcodes', 'Pricing & Finance', 'Physical & Compliance', 'SEO & Audience', 'Lifecycle & Merchandising'])
  })

  it('hold the short description first, then the full text', () => {
    render(<DetailSections p={{ id: 'p1', short_description: 'Cordless', description: 'Two speeds.' }} variants={[]} />)
    expect(screen.queryByText('Cordless')).toBeNull()
    openCard('Description')
    expect(valueOf('Short Description')).toBe('Cordless')
    expect(follows(screen.getByText('Cordless'), screen.getByText('Two speeds.'))).toBe(true)
  })

  it('open the barcodes only when asked', () => {
    render(<DetailSections p={{ id: 'p1' }} variants={[]} />)
    expect(screen.queryByText('barcodes:p1')).toBeNull()
    openCard('Barcodes')
    expect(screen.getByText('barcodes:p1')).toBeInTheDocument()
  })

  it('leave to the top of the page what it shows there', () => {
    render(<DetailSections p={{ ...product, categories: { name: 'Drills' }, brands: { name: 'Acme' }, mrp: 100, base_price: 80, discount_pct: 20, fragile: true, perishable: true }} variants={[]} />)
    for (const title of ['Details', 'Pricing & Finance', 'Shipping', 'Physical & Compliance']) openCard(title)
    for (const label of ['Category', 'Brand', 'Condition', 'Inventory Stock', 'Stock Status', 'Selling Price', 'MRP (incl. GST)', 'Discount %']) expect(screen.queryByText(label)).toBeNull()
    expect(screen.getByText('Perishable')).toBeInTheDocument()
    expect(screen.queryByText('Fragile')).toBeNull()
  })

  it("say the stored codes in the product form's words", () => {
    render(<DetailSections p={product} variants={[]} />)
    openCard('Shipping')
    expect(valueOf('Package Type')).toBe('Flat Poly (auto)')
    expect(valueOf('Shipping Class')).toBe('Cold Chain')
    openCard('Pricing & Finance')
    expect(valueOf('Tax Class')).toBe('Reduced')
    openCard('Physical & Compliance')
    expect(valueOf('Warranty')).toBe('12 months (Manufacturer)')
    openCard('SEO & Audience')
    expect(valueOf('Target Gender')).toBe('Unisex')
  })

  it('name the country of origin and the month of manufacture in words', () => {
    const { unmount } = render(<DetailSections p={{ id: 'p1', country_of_origin: 'IN', mfg_month_year: '2026-06' }} variants={[]} />)
    openCard('Shipping')
    openCard('Legal Metrology')
    expect(valueOf('Country of Origin')).toBe('India')
    expect(valueOf('Mfg. Month/Year')).toBe('June 2026')
    unmount()
    render(<DetailSections p={{ id: 'p2', country_of_origin: 'XQ', mfg_month_year: '06/2026' }} variants={[]} />)
    openCard('Shipping')
    openCard('Legal Metrology')
    expect(valueOf('Country of Origin')).toBe('XQ')
    expect(valueOf('Mfg. Month/Year')).toBe('06/2026')
  })

  it('say what a subscription to goods sold by the box bills, beside the price of one piece', () => {
    const box = { unit: 'box', factor: '10', dimension: 'count', is_base: true, variant_id: null, sub_variant_id: null }
    const nails = { id: 'p1', name: 'Nails', is_subscription: true, subscription_intervals: ['monthly'], subscription_prices: { monthly: 20 }, base_price: '23.60', product_units: [box] }
    const { unmount } = render(<DetailSections p={nails} variants={[]} />)
    openCard('Subscription')
    expect(screen.getByText('₹236.00 per box')).toBeInTheDocument()
    expect(screen.getByText('₹200.00 per box')).toBeInTheDocument()
    unmount()
    render(<DetailSections p={{ ...nails, product_units: [] }} variants={[]} />)
    openCard('Subscription')
    expect(screen.queryByText(/per box/)).toBeNull()
  })

  it("keep a package code of the store's own as typed, and leave out what is not set", () => {
    render(<DetailSections p={{ id: 'p1', package_type: 'BOX-12_L', shipping_class: '' }} variants={[]} />)
    openCard('Shipping')
    expect(valueOf('Package Type')).toBe('BOX-12_L')
    expect(screen.queryByText('Shipping Class')).toBeNull()
  })
})
