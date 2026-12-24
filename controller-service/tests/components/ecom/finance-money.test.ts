import { describe, it, expect } from 'vitest'
import { fmt, fmtIn, fmtWhole } from '@controller/app/(ecom)/ecom/dashboard/_components/finance'

describe('owner console money', () => {
  it('keeps rupee amounts letter for letter', () => {
    expect(fmt(-123456.5)).toBe('₹1,23,456.50')
    expect(fmt(0)).toBe('₹0.00')
    expect(fmtWhole(1180)).toBe('₹1,180')
    expect(fmtWhole(-1234.12)).toBe('₹1,234.12')
    expect(fmtIn(99, 'INR')).toBe('₹99.00')
    expect(fmtIn(99, null)).toBe('₹99.00')
  })

  it("prints a store's own amounts in its currency", () => {
    expect(fmtIn(-1234.5, 'EUR', 'en')).toBe('€1,234.50')
  })
})
