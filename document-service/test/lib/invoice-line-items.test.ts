import { describe, it, expect } from 'vitest'
import { invoiceLineSchema, priceInvoiceLines, quotationLineRow, quotationLineSchema, quotationTotals } from '../../src/lib/invoice-line-items'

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

describe('amounts at the store currency’s minor unit', () => {
  const yen = { orderIsIgst: false, taxRegime: 'none' as const, currency: 'JPY' }
  const line = (unit_price: number, discount_pct: number) =>
    invoiceLineSchema.parse({ product_name: 'Tea', unit: 'PCS', unit_price, quantity: 1, discount_pct, gst_rate: 0 })

  it('¥999 less 10% is ¥899, its discount ¥100', () => {
    for (const gstEnabled of [false, true]) {
      const priced = priceInvoiceLines([line(999, 10)], { ...yen, gstEnabled })
      expect(priced.lines[0]).toMatchObject({ total_price: 899, discount_amount: 100, tax_amount: 0 })
      expect(priced).toMatchObject({ subtotal: 899, taxAmount: 0, totalAmount: 899 })
    }
  })

  it('a yen document’s lines add up to its total', () => {
    // 95.4 + 194.4 + 50.4: whole-yen lines make 339, where rounding the unrounded sum would make 340.
    const priced = priceInvoiceLines([line(106, 10), line(216, 10), line(56, 10)], { ...yen, gstEnabled: false })
    expect(priced.lines.map(l => l.total_price)).toEqual([95, 194, 50])
    expect(priced).toMatchObject({ subtotal: 339, totalAmount: 339 })
  })

  it('an Indian document with paise is unchanged, with INR or no currency', () => {
    const lines = [
      invoiceLineSchema.parse({ product_name: 'Paint', unit: 'LTR', unit_price: 99.99, quantity: 3, discount_pct: 7.5, gst_rate: 18 }),
      // 1.005: round2 keeps ₹1.00, where roundMoney would make it ₹1.01.
      invoiceLineSchema.parse({ product_name: 'Sticker', unit: 'PCS', unit_price: 2.01, quantity: 0.5, gst_rate: 0 }),
    ]
    const india = priceInvoiceLines(lines, { gstEnabled: true, orderIsIgst: false, taxRegime: 'in_gst' })
    expect(india.lines[0]).toMatchObject({ total_price: 277.47, discount_amount: 19.07, taxable_amount: 235.14, cgst_amount: 21.17, sgst_amount: 21.16, tax_amount: 42.33 })
    expect(india.lines[1].total_price).toBe(1)
    expect(india).toMatchObject({ subtotal: 278.47, taxAmount: 42.33, totalAmount: 278.47 })
    for (const currency of ['INR', 'inr', null, undefined])
      expect(priceInvoiceLines(lines, { gstEnabled: true, orderIsIgst: false, taxRegime: 'in_gst', currency })).toEqual(india)
  })

  it('a yen quotation is in whole yen and adds up; an Indian one keeps its exact amounts', () => {
    const q = (rate: number, discount_pct: number) => quotationLineSchema.parse({ description: 'Tea', quantity: 1, rate, discount_pct, gst_rate: 0 })
    const rows = [q(999, 10), q(106, 10)].map(i => quotationLineRow(i, false, 'JPY'))
    expect(rows.map(r => r.amount)).toEqual([899, 95])
    expect(quotationTotals(rows, 'JPY')).toEqual({ subtotal: 994, cgst_amount: 0, sgst_amount: 0, igst_amount: 0, total_amount: 994 })
    const paint = quotationLineRow(quotationLineSchema.parse({ description: 'Paint', quantity: 3, rate: 99.99, discount_pct: 7.5, gst_rate: 18 }), true)
    expect(paint.amount).toBeCloseTo(277.47225, 9)
    expect(quotationTotals([paint]).total_amount).toBe(327.42)
    expect(quotationTotals([paint], 'INR')).toEqual(quotationTotals([paint]))
  })

  it('an inter-state quotation bears the same tax and total, all of it IGST', () => {
    const paint = quotationLineRow(quotationLineSchema.parse({ description: 'Paint', quantity: 3, rate: 99.99, discount_pct: 7.5, gst_rate: 18 }), true)
    const home = quotationTotals([paint])
    const away = quotationTotals([paint], 'INR', true)
    expect([away.cgst_amount, away.sgst_amount, home.igst_amount]).toEqual([0, 0, 0])
    expect(away.igst_amount).toBeCloseTo(home.cgst_amount + home.sgst_amount, 9)
    expect([away.subtotal, away.total_amount]).toEqual([home.subtotal, home.total_amount])
  })
})
