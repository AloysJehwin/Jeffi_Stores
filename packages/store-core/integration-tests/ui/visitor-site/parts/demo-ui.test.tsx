import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { defaultsForCountry } from '@jeffi/i18n'
import { DemoTotals } from '@/components/visitor/site/code/parts/cart/demo-ui'
import { StorePreviewConfig } from '@/contexts/StoreConfigContext'

const line = (price: number, qty: number) => ({ id: `l${price}`, name: 'Item', url: '#', image: null, price, mrp: null, qty, brand: null }) as any

describe('cart demo-ui', () => {
  it('DemoTotals sums the sample lines and counts items', () => {
    render(<DemoTotals lines={[line(500, 2), line(250.5, 1)]} />)
    expect(screen.getByText('Subtotal (3 items)')).toBeInTheDocument()
    expect(screen.getAllByText('₹1,250.50')).toHaveLength(2) // subtotal and total
    expect(screen.getByText('Price inclusive of all taxes')).toBeInTheDocument()
    expect(screen.queryByText('Delivery')).toBeNull()
  })

  it('shows free delivery on the checkout variant', () => {
    render(<DemoTotals lines={[line(100, 1)]} delivery />)
    expect(screen.getByText('Delivery')).toBeInTheDocument()
    expect(screen.getByText('Free')).toBeInTheDocument()
  })

  it("previews a store abroad with its own money and without India's tax line", () => {
    const germany = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<StorePreviewConfig region={germany}><DemoTotals lines={[line(500, 2), line(250.5, 1)]} /></StorePreviewConfig>)
    expect(screen.getAllByText('€1,250.50')).toHaveLength(2)
    expect(screen.queryByText('Price inclusive of all taxes')).toBeNull()
  })

  it('shows zero for no lines', () => {
    render(<DemoTotals lines={[]} />)
    expect(screen.getByText('Subtotal (0 items)')).toBeInTheDocument()
    expect(screen.getAllByText('₹0.00')).toHaveLength(2)
  })
})
