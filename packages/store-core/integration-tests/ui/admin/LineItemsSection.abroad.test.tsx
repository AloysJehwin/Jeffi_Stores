import { describe, it, expect } from 'vitest'
import { newCustomLineItem, newLineItem, seedLineItemFromSuggestion, startGstRate } from '@/components/admin/LineItemsSection'

// Abroad the server reads a line's rate as the rate it is sent, so a new line there starts at 0%.
describe('line items in a store abroad', () => {
  it('a new line starts at 18% in India and at 0% abroad', () => {
    expect(startGstRate(true)).toBe('18')
    expect(newLineItem(true).gst_rate).toBe('18')
    expect(newCustomLineItem(true)).toMatchObject({ is_custom: true, gst_rate: '18' })
    expect(startGstRate(false)).toBe('0')
    expect(newLineItem(false).gst_rate).toBe('0')
    expect(newCustomLineItem(false)).toMatchObject({ is_custom: true, gst_rate: '0', unit: 'PCS' })
  })

  it('a product picked abroad takes its price as it is, with no rate added', () => {
    const pipe = { product_id: 'p', name: 'Pipe', sku: 'P1', base_price: 100, gst_percentage: 18 }
    expect(seedLineItemFromSuggestion(pipe, true)).toMatchObject({ unit_price: 118, gst_rate: '18' })
    expect(seedLineItemFromSuggestion(pipe, false)).toMatchObject({ unit_price: 100, gst_rate: '0' })
    expect(seedLineItemFromSuggestion({ ...pipe, mrp: 120 }, false)).toMatchObject({ unit_price: 120, mrp: 120, gst_rate: '0' })
  })
})
