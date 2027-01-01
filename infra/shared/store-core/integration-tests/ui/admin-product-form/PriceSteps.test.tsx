import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import PriceSteps from '@/components/admin/product-form/PriceSteps'
import type { PriceVersion } from '@/lib/catalog/price-versions-shared'

afterEach(cleanup)
const v = (n: number, day: string, value: number | null): PriceVersion => ({ n, value, exTax: value, change: null, at: `${day}T00:00:00.000Z`, by: null, history: false })
const now = Date.parse('2026-12-11T00:00:00.000Z')
const draw = (versions: PriceVersion[]) => render(<PriceSteps versions={versions} format={n => `₹${n}`} label="Selling price" now={now} />)

describe('PriceSteps', () => {
  it('holds each price until the next one, with a gap where there was none', () => {
    const { container } = draw([v(1, '2026-12-01', 100), v(2, '2026-12-06', 200), v(3, '2026-12-08', null), v(4, '2026-12-10', 150)])
    expect(screen.getByRole('img', { name: 'Selling price' })).toHaveTextContent('₹200')
    expect(container.querySelector('path')!.getAttribute('d')).toBe('M0 92H50L50 8H70M90 50H100')
    expect(screen.getAllByTitle(/2026: ₹/)).toHaveLength(3)
  })

  it('draws nothing for a price that never changed', () => {
    expect(draw([v(1, '2026-12-01', 100)]).container).toBeEmptyDOMElement()
  })
})
