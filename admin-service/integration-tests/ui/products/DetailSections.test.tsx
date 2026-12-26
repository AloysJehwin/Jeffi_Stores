import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import { DetailSections } from '@admin/app/(admin)/admin/products/[id]/view/_components/DetailSections'

const product = {
  id: 'p1', inventory_quantity: 3, condition: 'open_box', stock_status: 'Low Stock', package_type: 'flat_poly_auto', shipping_class: 'cold_chain',
  tax_class: 'reduced', warranty_months: 12, warranty_type: 'manufacturer', target_gender: 'unisex',
}
const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const openCard = (title: string) => fireEvent.click(screen.getByRole('button', { name: title }))

describe('the cards of a product', () => {
  it("say the stored codes in the product form's words", () => {
    render(<DetailSections p={product} variants={[]} />)
    expect(valueOf('Condition')).toBe('Open Box')
    expect(valueOf('Package Type')).toBe('Flat Poly (auto)')
    expect(valueOf('Shipping Class')).toBe('Cold Chain')
    expect(valueOf('Stock Status')).toBe('Low Stock')
    openCard('Pricing & Finance')
    expect(valueOf('Tax Class')).toBe('Reduced')
    openCard('Physical & Compliance')
    expect(valueOf('Warranty')).toBe('12 months (Manufacturer)')
    openCard('SEO & Audience')
    expect(valueOf('Target Gender')).toBe('Unisex')
  })

  it('name the lowest price of a product with options, whose own price is 0', () => {
    const { unmount } = render(<DetailSections p={{ id: 'p1', has_variants: true, base_price: '0.00', variant_min_price: '10.90' }} variants={[]} />)
    openCard('Pricing & Finance')
    expect(valueOf('Selling Price')).toBe('From ₹10.90')
    unmount()
    render(<DetailSections p={{ id: 'p2', has_variants: false, base_price: '3.50', variant_min_price: null }} variants={[]} />)
    openCard('Pricing & Finance')
    expect(valueOf('Selling Price')).toBe('₹3.50')
  })

  it('name the country of origin and the month of manufacture in words', () => {
    const { unmount } = render(<DetailSections p={{ id: 'p1', country_of_origin: 'IN', mfg_month_year: '2026-06' }} variants={[]} />)
    openCard('Legal Metrology')
    expect(valueOf('Country of Origin')).toBe('India')
    expect(valueOf('Mfg. Month/Year')).toBe('June 2026')
    unmount()
    render(<DetailSections p={{ id: 'p2', country_of_origin: 'XQ', mfg_month_year: '06/2026' }} variants={[]} />)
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
    render(<DetailSections p={{ id: 'p1', package_type: 'BOX-12_L', condition: null, shipping_class: '' }} variants={[]} />)
    expect(valueOf('Package Type')).toBe('BOX-12_L')
    expect(screen.queryByText('Condition')).toBeNull()
    expect(screen.queryByText('Shipping Class')).toBeNull()
  })
})
