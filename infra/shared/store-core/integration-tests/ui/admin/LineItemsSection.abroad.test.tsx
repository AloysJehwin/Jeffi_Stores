import { describe, it, expect } from 'vitest'
import type { TaxRegime } from '@jeffi/i18n'
import { lineItemPayload, newCustomLineItem, newLineItem, seedLineItemFromSuggestion, startGstRate, type LineItem } from '@/components/admin/LineItemsSection'
import { invoiceLineSchema, priceInvoiceLines, quotationLineAmount, quotationLineSchema } from '@/lib/documents/invoice-line-items'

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

  it('a picked product takes its price as it is, in India and abroad: no rate is added', () => {
    const pipe = { product_id: 'p', name: 'Pipe', sku: 'P1', base_price: 118, gst_percentage: 18 }
    expect(seedLineItemFromSuggestion(pipe, true)).toMatchObject({ unit_price: 118, gst_rate: '18' })
    expect(seedLineItemFromSuggestion(pipe, false)).toMatchObject({ unit_price: 118, gst_rate: '0' })
    expect(seedLineItemFromSuggestion({ ...pipe, mrp: 120 }, false)).toMatchObject({ unit_price: 120, mrp: 120, gst_rate: '0' })
  })
})

// ₹118.00 in the shop: ₹100.00 and ₹18.00 GST.
describe('a picked product costs on a paper what the shop asks', () => {
  const HAMMER = { product_id: '11111111-2222-4333-8444-555555555555', name: 'Hammer', sku: 'H1', base_price: 118, price_ex_gst: 100, gst_percentage: 18 }
  const BOX = { buy_unit: 'box', sell_unit_factor: 10, sell_unit_dimension: 'count' }
  /** Total, taxable part and tax of the line, as an invoice and a cash sale save them. */
  const invoiced = (line: LineItem, gstEnabled = true, taxRegime: TaxRegime = 'in_gst') => {
    const [l] = priceInvoiceLines([invoiceLineSchema.parse(lineItemPayload(line))], { gstEnabled, orderIsIgst: false, taxRegime }).lines
    return [l.total_price, l.taxable_amount, l.tax_amount]
  }
  /** Before tax, as a quotation saves it: its form sends the rate so. */
  const quoted = (line: LineItem) => {
    const p = lineItemPayload(line)
    return quotationLineAmount(quotationLineSchema.parse({ ...p, description: p.product_name, rate: p.unit_price / (1 + Number(p.gst_rate) / 100) }))
  }

  it('without an MRP: its price as it is, by the piece and by the box, with GST on and off, in India and abroad', () => {
    const line = seedLineItemFromSuggestion(HAMMER, true)
    expect(line).toMatchObject({ unit_price: 118, mrp: 0, discount_pct: 0 })
    expect(invoiced(line)).toEqual([118, 100, 18])
    expect(quoted(line)).toBeCloseTo(100, 6)
    expect(invoiced({ ...line, ...BOX })).toEqual([1180, 1000, 180])
    expect(quoted({ ...line, ...BOX })).toBeCloseTo(1000, 6)
    expect(invoiced(line, false)[0]).toBe(100)
    expect(invoiced(seedLineItemFromSuggestion(HAMMER, false), true, 'simple')[0]).toBe(118)
  })

  it('without an MRP its own discount is in the price already, and does not come off again', () => {
    const line = seedLineItemFromSuggestion({ ...HAMMER, discount_pct: 10 }, true)
    expect(line).toMatchObject({ unit_price: 118, discount_pct: 0 })
    expect(invoiced(line)).toEqual([118, 100, 18])
  })

  it('with an MRP: that, less its discount', () => {
    const line = seedLineItemFromSuggestion({ ...HAMMER, mrp: 236, discount_pct: 50 }, true)
    expect(line).toMatchObject({ unit_price: 236, mrp: 236, discount_pct: 50 })
    expect(invoiced(line)).toEqual([118, 100, 18])
    expect(quoted(line)).toBeCloseTo(100, 6)
  })
})
