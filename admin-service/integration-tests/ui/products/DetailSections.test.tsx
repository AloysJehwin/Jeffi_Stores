import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/UnitsManager', () => ({ default: () => <div>units</div> }))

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

  it("keep a package code of the store's own as typed, and leave out what is not set", () => {
    render(<DetailSections p={{ id: 'p1', package_type: 'BOX-12_L', condition: null, shipping_class: '' }} variants={[]} />)
    expect(valueOf('Package Type')).toBe('BOX-12_L')
    expect(screen.queryByText('Condition')).toBeNull()
    expect(screen.queryByText('Shipping Class')).toBeNull()
  })
})
