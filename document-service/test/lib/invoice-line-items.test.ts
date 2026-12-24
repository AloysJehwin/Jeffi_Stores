import { describe, it, expect } from 'vitest'
import { invoiceLineSchema, priceInvoiceLines } from '../../src/lib/invoice-line-items'

describe('priceInvoiceLines under a tax regime', () => {
  const installation = invoiceLineSchema.parse({ product_name: 'Installation', unit: 'JOB', unit_price: 118, quantity: 1, gst_rate: 18 })

  it('a store with regime none saves a typed price as the price; India with GST off still takes GST out', () => {
    const abroad = priceInvoiceLines([installation], { gstEnabled: false, orderIsIgst: false, taxRegime: 'none' })
    expect(abroad.lines[0]).toMatchObject({ unit_price: 118, total_price: 118, gst_rate: 0, tax_amount: 0 })
    expect(abroad.totalAmount).toBe(118)
    expect(abroad.taxAmount).toBe(0)

    for (const india of [{ taxRegime: 'in_gst' as const }, {}]) {
      const priced = priceInvoiceLines([installation], { gstEnabled: false, orderIsIgst: false, ...india })
      expect(priced.lines[0].total_price).toBe(100)
      expect(priced.totalAmount).toBe(100)
    }
  })

  it('regime none charges no tax whatever the screen sent', () => {
    const abroad = priceInvoiceLines([installation], { gstEnabled: true, orderIsIgst: false, taxRegime: 'none' })
    expect(abroad.lines[0]).toMatchObject({ total_price: 118, gst_rate: 0, tax_amount: 0 })
    expect(abroad.taxAmount).toBe(0)

    const india = priceInvoiceLines([installation], { gstEnabled: true, orderIsIgst: false, taxRegime: 'in_gst' })
    expect(india.lines[0]).toMatchObject({ total_price: 118, gst_rate: 18, taxable_amount: 100, tax_amount: 18 })
  })
})
