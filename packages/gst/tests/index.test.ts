import { describe, it, expect } from 'vitest'
import {
  getStateCode,
  stateFromCode,
  isInterState,
  gstinStateCode,
  gstinInput,
  isGstin,
  gstinOf,
  supplyStateCode,
  isInterStateSupply,
  quotationParties,
  round2,
  calculateGST,
  halveTaxes,
  getFinancialYear,
  generateInvoiceNumber,
  isRegistered,
  needsEInvoice,
} from '../src/index'

describe('getStateCode', () => {
  it('returns empty string for falsy input', () => {
    expect(getStateCode('')).toBe('')
    expect(getStateCode(undefined as any)).toBe('')
  })
  it('normalizes case and whitespace then looks up', () => {
    expect(getStateCode('Tamil Nadu')).toBe('33')
    expect(getStateCode('  KARNATAKA  ')).toBe('29')
    expect(getStateCode('delhi')).toBe('07')
  })
  it('returns empty string for an unknown state', () => {
    expect(getStateCode('Narnia')).toBe('')
  })
})

describe('stateFromCode', () => {
  it('maps a code back to a title-cased state name', () => {
    expect(stateFromCode('33')).toBe('Tamil Nadu')
    expect(stateFromCode('07')).toBe('Delhi')
    expect(stateFromCode('29')).toBe('Karnataka')
  })
  it('returns empty string for an unknown code', () => {
    expect(stateFromCode('99')).toBe('')
  })
})

describe('isInterState', () => {
  it('false when the buyer state is unknown', () => {
    expect(isInterState('Narnia', '33')).toBe(false)
  })
  it('false when the seller state code is empty', () => {
    expect(isInterState('Tamil Nadu', '')).toBe(false)
  })
  it('false when buyer and seller are the same state (intra-state)', () => {
    expect(isInterState('Tamil Nadu', '33')).toBe(false)
  })
  it('true when buyer and seller differ (inter-state)', () => {
    expect(isInterState('Karnataka', '33')).toBe(true)
  })
})

describe('isGstin', () => {
  it('takes a GSTIN however it is written, a tax deductor’s too', () => {
    for (const ok of ['29ABCDE1234F1Z5', '27AAPFU0939F1ZV', ' 22aaaaa0000a1z5 ', '33AAAGT1234B2DK', '97AAAAA0000A1Z5']) expect(isGstin(ok), ok).toBe(true)
  })
  it('refuses any other text', () => {
    for (const bad of ['', null, undefined, 'ABC123', '29ABCDE1234F1Z', '29ABCDE1234F1Z55', '29 ABCDE1234F1Z5', '00ABCDE1234F1Z5', '40ABCDE1234F1Z5', '29ABCD11234F1Z5', '29ABCDE1234F0Z5', 'DE123456789'])
      expect(isGstin(bad), String(bad)).toBe(false)
  })
  it('hands on the one an account holds in capitals, and no other text', () => {
    expect(gstinOf(' 29abcde1234f1z5 ')).toBe('29ABCDE1234F1Z5')
    for (const other of ['Applied for', '', null, undefined]) expect(gstinOf(other)).toBeNull()
  })
  it('keeps the letters and digits of what is typed or pasted', () => {
    expect(gstinInput(' 29 abcde-1234 f1z5 and more')).toBe('29ABCDE1234F1Z5')
  })
})

describe('the state an Indian sale is taxed in', () => {
  const store = '29'
  it('reads the state of a GSTIN, and none from one that names no state', () => {
    expect(gstinStateCode('33AAAPS1234S1ZH')).toBe('33')
    expect(gstinStateCode(' 07AAAPS1234S1ZH')).toBe('07')
    for (const bad of ['', null, undefined, 'AB1234', '99AAAPS1234S1ZH', '7']) expect(gstinStateCode(bad)).toBe('')
  })
  it('is the state of a separate buyer with a GSTIN, wherever the goods go', () => {
    const p = { shipTo: 'Karnataka', billTo: { gstin: '33AAAPS1234S1ZH' }, store }
    expect(supplyStateCode(p)).toBe('33')
    expect(isInterStateSupply(p)).toBe(true)
    expect(isInterStateSupply({ shipTo: 'Tamil Nadu', billTo: { gstin: '29AAAPS1234S1ZH' }, store })).toBe(false)
  })
  it('is where the goods go for a separate buyer without a GSTIN, and for a sale without a separate buyer', () => {
    expect(supplyStateCode({ shipTo: 'Karnataka', billTo: { gstin: '' }, store })).toBe('29')
    expect(isInterStateSupply({ shipTo: 'Karnataka', billTo: {}, store })).toBe(false)
    expect(isInterStateSupply({ shipTo: 'Kerala', billTo: { gstin: 'not a gstin' }, store })).toBe(true)
    expect(supplyStateCode({ shipTo: '32', store })).toBe('32')
  })
  it("is the store's own state when nothing says where", () => {
    expect(supplyStateCode({ shipTo: 'Narnia', store })).toBe('29')
    expect(supplyStateCode({ store })).toBe('29')
    expect(isInterStateSupply({ store })).toBe(false)
    expect(isInterStateSupply({ shipTo: 'Kerala', billTo: { gstin: '33AAAPS1234S1ZH' } })).toBe(false)
  })
  it("reads a quotation's parties as its invoice records them", () => {
    const q = { consignee_state: 'Tamil Nadu', consignee_gstin: '33AAAPS1234S1ZH', buyer_state: 'Karnataka' }
    expect(quotationParties({ ...q, buyer_same: true })).toEqual({ shipTo: 'Tamil Nadu', billTo: null })
    expect(quotationParties({ consignee_state: 'Kerala', buyer_same: false })).toEqual({ shipTo: 'Kerala', billTo: null })
    expect(quotationParties({ ...q, buyer_same: false, buyer_gstin: '29AAAPS1234S1ZH' }).billTo).toEqual({ gstin: '29AAAPS1234S1ZH' })
    expect(quotationParties({ ...q, buyer_same: false }).billTo).toEqual({ gstin: '33AAAPS1234S1ZH' })
    expect(quotationParties({ ...q, consignee_gstin: null, buyer_same: false }).billTo).toEqual({ gstin: null })
  })

  it('agrees with isInterState for every sale without a separate buyer', () => {
    for (const ship of ['Tamil Nadu', 'Karnataka', 'Narnia', '', 'andhra pradesh'])
      for (const own of ['29', '33', ''])
        expect(isInterStateSupply({ shipTo: ship, billTo: null, store: own })).toBe(isInterState(ship, own))
  })
})

describe('round2', () => {
  it('rounds to two decimals without float drift', () => {
    expect(round2(1.005)).toBe(1) // toFixed(2) of 1.005 → "1.00"
    expect(round2(2.345)).toBe(2.35)
    expect(round2(10)).toBe(10)
    expect(round2(-3.14159)).toBe(-3.14)
  })
})

describe('calculateGST', () => {
  it('returns no tax when rate is zero or negative', () => {
    expect(calculateGST(100, 0, false)).toEqual({ taxableAmount: 100, cgst: 0, sgst: 0, igst: 0, totalTax: 0 })
    expect(calculateGST(100, -5, true)).toEqual({ taxableAmount: 100, cgst: 0, sgst: 0, igst: 0, totalTax: 0 })
  })
  it('splits inclusive price into IGST for inter-state', () => {
    // 118 inclusive @ 18%: taxable = 118/1.18 = 100, tax = 18
    const r = calculateGST(118, 18, true)
    expect(r).toEqual({ taxableAmount: 100, cgst: 0, sgst: 0, igst: 18, totalTax: 18 })
  })
  it('splits into equal CGST/SGST for intra-state', () => {
    const r = calculateGST(118, 18, false)
    expect(r).toEqual({ taxableAmount: 100, cgst: 9, sgst: 9, igst: 0, totalTax: 18 })
  })
  it('keeps cgst+sgst equal to totalTax when half is not exact', () => {
    // 105 inclusive @ 5%: taxable = 105/1.05 = 100, tax = 5; half = 2.5 each
    const r = calculateGST(105, 5, false)
    expect(r.taxableAmount).toBe(100)
    expect(r.totalTax).toBe(5)
    expect(r.cgst).toBe(2.5)
    expect(r.sgst).toBe(2.5)
    expect(round2(r.cgst + r.sgst)).toBe(r.totalTax)
  })
  it('handles an odd total tax so the split still sums exactly', () => {
    // Craft a case where totalTax has an odd last cent.
    // 112.03 @ 12%: taxable = 112.03/1.12 = 100.026... → 100.03, tax = 12.00
    const r = calculateGST(112.03, 12, false)
    expect(round2(r.cgst + r.sgst)).toBe(r.totalTax)
    expect(r.igst).toBe(0)
  })
})

describe('halveTaxes', () => {
  it('halves each tax so that the two add up to it; the odd paise take turns', () => {
    expect(halveTaxes([36, 17.91, 18.01, 18.03, 0])).toEqual([
      { cgst: 18, sgst: 18 },
      { cgst: 8.96, sgst: 8.95 },
      { cgst: 9, sgst: 9.01 },
      { cgst: 9.02, sgst: 9.01 },
      { cgst: 0, sgst: 0 },
    ])
  })

  it('keeps CGST and SGST of an invoice within a paisa, however many lines have an odd tax', () => {
    const paise = Array.from({ length: 3001 }, (_, i) => i * 7 + 1)
    let apart = 0
    halveTaxes(paise.map(p => p / 100)).forEach((h, i) => {
      const [c, s] = [Math.round(h.cgst * 100), Math.round(h.sgst * 100)]
      expect(c + s).toBe(paise[i])
      apart += c - s
      expect([0, 1]).toContain(apart)
    })
  })
})

describe('getFinancialYear', () => {
  it('uses the current calendar year when month is April or later', () => {
    expect(getFinancialYear(new Date(2026, 3, 1))).toBe('26-27') // April
    expect(getFinancialYear(new Date(2026, 11, 31))).toBe('26-27') // December
  })
  it('rolls back a year for Jan/Feb/March', () => {
    expect(getFinancialYear(new Date(2026, 0, 15))).toBe('25-26') // January
    expect(getFinancialYear(new Date(2026, 2, 31))).toBe('25-26') // March
  })
  it('defaults to the current date when no arg is given', () => {
    expect(getFinancialYear()).toMatch(/^\d{2}-\d{2}$/)
  })
})

describe('generateInvoiceNumber', () => {
  it('pads the sequence to three digits', () => {
    expect(generateInvoiceNumber('INV', '26-27', 7)).toBe('INV/26-27/007')
  })
  it('does not truncate a sequence longer than three digits', () => {
    expect(generateInvoiceNumber('INV', '26-27', 1234)).toBe('INV/26-27/1234')
  })
})

describe('isRegistered', () => {
  it('holds an invoice under its IRN until the registration is cancelled', () => {
    expect(isRegistered({ irn: 'IRN1', irn_status: 'generated' })).toBe(true)
    expect(isRegistered({ irn: 'IRN1' })).toBe(true)
    expect(isRegistered({ irn: 'IRN1', irn_status: 'cancelled' })).toBe(false)
    expect(isRegistered({ irn: null, irn_status: 'pending' })).toBe(false)
  })
})

describe('needsEInvoice', () => {
  it('asks for one where a registered buyer paid GST, and on every export', () => {
    const buyer_gstin = '33AAAPS1234S1ZH'
    expect(needsEInvoice({ buyer_gstin, cgst_amount: '9.00', sgst_amount: '9.00', igst_amount: '0.00' })).toBe(true)
    expect(needsEInvoice({ buyer_gstin, cgst_amount: 0, sgst_amount: 0, igst_amount: 18 })).toBe(true)
    // Goods at 0%, or a store without GST: a bill of supply.
    expect(needsEInvoice({ buyer_gstin, cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: null })).toBe(false)
    expect(needsEInvoice({ buyer_gstin: null, cgst_amount: '9.00', sgst_amount: '9.00' })).toBe(false)
    expect(needsEInvoice({ buyer_gstin: null, export_type: 'lut', igst_amount: '0.00' })).toBe(true)
  })
})
