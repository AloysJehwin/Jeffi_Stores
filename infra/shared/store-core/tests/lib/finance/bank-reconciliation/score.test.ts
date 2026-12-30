import { describe, it, expect } from 'vitest'
import { prepareLine, rankScored, scoreCandidate, windowGap, type MatchLine } from '@/lib/finance/bank-reconciliation/score'
import type { BankCandidate } from '@/lib/finance/bank-reconciliation/types'

const line = (o: Partial<MatchLine> = {}) =>
  prepareLine({
    txnDate: '2026-12-10',
    valueDate: null,
    description: 'NEFT CR AXISN52026121000123 RAZORPAY SOFTWARE PVT LTD',
    reference: null,
    debitPaise: 0,
    creditPaise: 4520050,
    channel: 'neft',
    utr: 'AXISN52026121000123',
    counterparty: 'RAZORPAY SOFTWARE PVT LTD',
    counterpartyVpa: null,
    counterpartyKind: 'payment_gateway',
    counterpartyBrand: 'razorpay',
    matchedPaise: 0,
    ...o,
  })

const cand = (o: Partial<BankCandidate> = {}): BankCandidate => ({
  type: 'razorpay_settlement',
  id: 'setl_NxQ7bA12cD34eF',
  direction: 'credit',
  amountPaise: 4520050,
  remainingPaise: 4520050,
  date: '2026-12-09',
  windowBefore: 1,
  windowAfter: 4,
  utr: 'AXISN52026121000123',
  refs: ['setl_NxQ7bA12cD34eF'],
  party: null,
  vpa: null,
  brand: 'razorpay',
  method: 'neft',
  group: null,
  label: 'setl_NxQ7bA12cD34eF',
  orderId: null,
  expenseId: null,
  ...o,
})

describe('scoreCandidate', () => {
  it('is sure on the same UTR and the exact amount', () => {
    expect(scoreCandidate(line(), cand())).toMatchObject({ tier: 'sure', confidence: 100, reasons: ['utr', 'amount'] })
  })

  it('is sure when the record id is printed in the narration', () => {
    const l = line({ utr: null, description: 'BY TRANSFER SETL NXQ7BA12CD34EF RAZORPAY' })
    expect(scoreCandidate(l, cand({ utr: null }))).toMatchObject({ tier: 'sure', confidence: 95, reasons: ['reference', 'amount'] })
  })

  it('finds a UTR inside the narration when the parser gave none', () => {
    expect(scoreCandidate(line({ utr: null }), cand())?.tier).toBe('sure')
  })

  it('only suggests when the id matches but the amount does not', () => {
    expect(scoreCandidate(line({ creditPaise: 4000000 }), cand())).toMatchObject({ tier: 'likely', reasons: ['utr', 'partial_amount'] })
  })

  it('is likely on exact amount, inside the window, with the brand in the narration', () => {
    const s = scoreCandidate(line({ utr: null, description: 'NEFT RAZORPAY SOFTWARE' }), cand({ utr: null, refs: [] }))
    expect(s?.tier).toBe('likely')
    expect(s?.reasons).toEqual(expect.arrayContaining(['amount', 'near_date', 'brand', 'method']))
  })

  it('is likely for a supplier payment whose name is in the narration', () => {
    const l = line({ creditPaise: 0, debitPaise: 1180000, utr: null, description: 'IMPS/P2A/634512/SRI BALAJI TRADERS/HDFC', counterparty: null, counterpartyKind: 'unknown', counterpartyBrand: null, channel: 'imps' })
    const c = cand({ type: 'expense_payment', direction: 'debit', amountPaise: 1180000, remainingPaise: 1180000, date: '2026-12-08', windowBefore: 5, windowAfter: 5, utr: null, refs: [], brand: null, party: 'Balaji Traders Pvt Ltd', method: 'bank_transfer' })
    const s = scoreCandidate(l, c)
    expect(s?.tier).toBe('likely')
    expect(s?.reasons).toContain('name')
  })

  it('is only possible on exact amount and date with nothing else agreeing', () => {
    const l = line({ utr: null, description: 'BY CLG 004512', counterparty: null, counterpartyBrand: null, counterpartyKind: 'unknown', channel: 'cheque' })
    expect(scoreCandidate(l, cand({ utr: null, refs: [], brand: null }))).toMatchObject({ tier: 'possible' })
  })

  it('matches the payer VPA for direct UPI', () => {
    const l = line({ creditPaise: 99900, utr: null, description: 'UPI/634512987654/PRIYA/priya@okhdfc', channel: 'upi', counterpartyVpa: 'Priya@OKHDFC', counterpartyBrand: null, counterpartyKind: 'person_or_business' })
    const c = cand({ type: 'upi_payment', amountPaise: 99900, remainingPaise: 99900, date: '2026-12-10', windowBefore: 0, windowAfter: 3, utr: null, refs: [], brand: null, vpa: 'priya@okhdfc', method: 'upi' })
    expect(scoreCandidate(l, c)?.reasons).toEqual(expect.arrayContaining(['vpa', 'same_day', 'method']))
  })

  it('rejects the other direction, another amount without an id, and dates outside the window', () => {
    const plain = { utr: null, refs: [] }
    expect(scoreCandidate(line(), cand({ direction: 'debit' }))).toBeNull()
    expect(scoreCandidate(line({ utr: null, description: 'NEFT RAZORPAY' }), cand({ ...plain, remainingPaise: 100 }))).toBeNull()
    expect(scoreCandidate(line({ utr: null, description: 'NEFT RAZORPAY' }), cand({ ...plain, date: '2026-11-20' }))).toBeNull()
  })

  it('ignores records already fully linked and lines with nothing open', () => {
    expect(scoreCandidate(line(), cand({ remainingPaise: 0 }))).toBeNull()
    expect(scoreCandidate(line({ matchedPaise: 4520050 }), cand())).toBeNull()
  })

  it('scores against what is still open on a partly linked line', () => {
    const s = scoreCandidate(line({ matchedPaise: 520050, utr: null, description: 'NEFT RAZORPAY' }), cand({ utr: null, refs: [], amountPaise: 4000000, remainingPaise: 4000000 }))
    expect(s?.tier).toBe('likely')
  })

  it('does not treat a short number in the narration as a reference', () => {
    const l = line({ utr: null, description: 'UPI 1234567 PAYMENT', counterparty: null, counterpartyBrand: null, counterpartyKind: 'unknown' })
    expect(scoreCandidate(l, cand({ utr: null, refs: ['1234567'], brand: null, date: '2026-11-01' }))).toBeNull()
  })
})

describe('windowGap', () => {
  it('uses the value date when it is nearer', () => {
    expect(windowGap({ txnDate: '2026-12-15', valueDate: '2026-12-10' }, { date: '2026-12-10', windowBefore: 0, windowAfter: 3 })).toBe(0)
    expect(windowGap({ txnDate: '2026-12-15', valueDate: null }, { date: '2026-12-10', windowBefore: 0, windowAfter: 3 })).toBeNull()
    expect(windowGap({ txnDate: '2026-12-09', valueDate: null }, { date: '2026-12-10', windowBefore: 1, windowAfter: 3 })).toBe(-1)
  })
})

describe('rankScored', () => {
  it('puts sure before likely before possible, then confidence, then the nearer date', () => {
    const l = line()
    const s = (tier: 'sure' | 'likely' | 'possible', confidence: number, date: string) => ({ candidate: cand({ id: `${tier}${confidence}${date}`, date }), tier, confidence, reasons: [] })
    const ranked = rankScored([s('possible', 50, '2026-12-10'), s('likely', 70, '2026-12-07'), s('likely', 70, '2026-12-09'), s('sure', 95, '2026-12-01')], l)
    expect(ranked.map(r => r.candidate.id)).toEqual(['sure952026-12-01', 'likely702026-12-09', 'likely702026-12-07', 'possible502026-12-10'])
  })
})
