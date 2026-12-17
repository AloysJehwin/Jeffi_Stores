import { describe, it, expect } from 'vitest'
import { calcGst } from '@controller/app/(ecom)/ecom/tools/_lib/gst'
import { amountInWords, inr } from '@controller/app/(ecom)/ecom/tools/_lib/money'
import { calcMargin, priceForMargin } from '@controller/app/(ecom)/ecom/tools/_lib/margin'
import { isUpiId, upiLink, normalizeWebLink } from '@controller/app/(ecom)/ecom/tools/_lib/upi'
import { computeInvoice, isGstin } from '@controller/app/(ecom)/ecom/tools/_lib/invoice'
import { buildPolicies } from '@controller/app/(ecom)/ecom/tools/_lib/policy'

describe('free tools maths', () => {
  it('adds and removes GST with the right split', () => {
    expect(calcGst({ amount: 1000, rate: 18, mode: 'add', interstate: false })).toMatchObject({ base: 1000, tax: 180, total: 1180, cgst: 90, sgst: 90, igst: 0 })
    expect(calcGst({ amount: 1180, rate: 18, mode: 'remove', interstate: true })).toMatchObject({ base: 1000, igst: 180, cgst: 0 })
    expect(calcGst({ amount: NaN, rate: 18, mode: 'add', interstate: false })).toBeNull()
  })

  it('formats Indian money and words', () => {
    expect(inr(123456)).toBe('₹1,23,456.00')
    expect(amountInWords(123456.5)).toBe('Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only')
    expect(amountInWords(20000000)).toBe('Rupees Two Crore Only')
  })

  it('works out margin and the price for a target', () => {
    const base = { cost: 500, commissionPct: 10, fixedFee: 20, shipping: 60, gatewayPct: 2, gstPct: 18 }
    const r = calcMargin({ ...base, price: 1180 })!
    expect(r.profit).toBeCloseTo(1000 - 500 - 118 - 23.6 - 20 - 60, 5)
    const p = priceForMargin(base, 20)!
    expect(calcMargin({ ...base, price: p })!.marginPct).toBeCloseTo(20, 5)
    expect(priceForMargin({ ...base, commissionPct: 90, gatewayPct: 5 }, 20)).toBeNull()
  })

  it('builds UPI and web links', () => {
    expect(isUpiId('shop@okbank')).toBe(true)
    expect(isUpiId('shop')).toBe(false)
    expect(upiLink({ pa: 'shop@okbank', pn: 'My Shop', am: 250, tn: 'Order 1' })).toBe('upi://pay?pa=shop%40okbank&pn=My%20Shop&am=250.00&cu=INR&tn=Order%201')
    expect(normalizeWebLink('store.in')).toBe('https://store.in/')
    expect(normalizeWebLink('nope')).toBeNull()
  })

  it('totals an invoice and checks GSTIN format', () => {
    const t = computeInvoice([{ desc: 'a', hsn: '1', qty: 2, rate: 500, gst: 18 }], false)
    expect(t).toMatchObject({ taxable: 1000, cgst: 90, sgst: 90, total: 1180 })
    expect(isGstin('22AAAAA0000A1Z5')).toBe(true)
    expect(isGstin('99AAAAA0000A1Z5')).toBe(false)
  })

  it('fills the policy templates', () => {
    const p = buildPolicies({ business: 'Acme', contact: 'a@b.in', returnDays: 10, refund: 'credit', regions: 'All India', dispatchDays: '1-2', deliveryDays: '3-7', cod: true })
    expect(p.returns).toContain('within 10 days')
    expect(p.returns).toContain('as store credit')
    expect(p.shipping).toContain('cash on delivery')
    expect(p.privacy).toContain('Acme')
  })
})
