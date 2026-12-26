import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import VariantUnitsLine from '@/components/admin/product-form/VariantUnitsLine'

const box = { id: 'u1', unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, min_qty: 1, qty_step: 1 }
const metre = { id: 'u2', unit: 'm', factor: 1, dimension: 'length', is_base: true, min_qty: 1, qty_step: 1 }

afterEach(() => {
  region = undefined
})

describe('VariantUnitsLine', () => {
  it('says nothing before the units have loaded', () => {
    const { container } = render(<VariantUnitsLine line={undefined} price={10} onEdit={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says whose units it sells in when it has none of its own', () => {
    const { rerender } = render(<VariantUnitsLine line={{ from: 'product', units: [metre] }} price={40} />)
    expect(screen.getByText("Sells in the product's units")).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<VariantUnitsLine line={{ from: 'variant', units: [metre] }} price={40} />)
    expect(screen.getByText("Sells in the variant's units")).toBeInTheDocument()
  })

  it('names its own, and gives the price only where a unit holds more than the price is typed for', () => {
    const { rerender } = render(<VariantUnitsLine line={{ from: 'own', units: [metre] }} price={40} onEdit={vi.fn()} />)
    expect(screen.getByText('Per metre')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit unit' })).toBeInTheDocument()
    rerender(<VariantUnitsLine line={{ from: 'own', units: [{ ...box, display_label: 'Jumbo box' }] }} price="" onEdit={vi.fn()} />)
    expect(screen.getByText('Jumbo box of 10 pieces')).toBeInTheDocument()
  })

  it("abroad the prices are in the store's currency", () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    render(<VariantUnitsLine line={{ from: 'own', units: [box] }} price="2.5" />)
    expect(screen.getByText('Box of 10 pieces · €25.00 per box · €2.50 per piece')).toBeInTheDocument()
  })
})
