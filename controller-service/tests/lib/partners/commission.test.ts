import { describe, it, expect } from 'vitest'
import { partnerTerms } from '@controller/lib/partners/config'
import { addMonths, allocatePayout, commissionFor, monthsLeft } from '@controller/lib/partners/commission'

const partner = { status: 'active', commissionPct: 10, commissionMonths: 12 }
const FIRST = new Date('2026-01-31T10:00:00Z')

describe('partnerTerms', () => {
  it('defaults to 10% for 12 months and reads the env', () => {
    expect(partnerTerms({})).toEqual({ pct: 10, months: 12 })
    expect(partnerTerms({ PARTNER_COMMISSION_PCT: '12.5', PARTNER_COMMISSION_MONTHS: '6' })).toEqual({ pct: 12.5, months: 6 })
    expect(partnerTerms({ PARTNER_COMMISSION_PCT: '0', PARTNER_COMMISSION_MONTHS: '1.5' })).toEqual({ pct: 10, months: 12 })
    expect(partnerTerms({ PARTNER_COMMISSION_PCT: '101', PARTNER_COMMISSION_MONTHS: 'x' })).toEqual({ pct: 10, months: 12 })
  })
})

describe('addMonths', () => {
  it('clamps to the end of a shorter month', () => {
    expect(addMonths(FIRST, 1).toISOString()).toBe('2026-02-28T10:00:00.000Z')
    expect(addMonths(FIRST, 12).toISOString()).toBe('2027-01-31T10:00:00.000Z')
  })
})

describe('commissionFor', () => {
  const at = (chargedAt: string, o: Partial<Parameters<typeof commissionFor>[0]> = {}) => commissionFor({ chargePaise: 49900, chargedAt: new Date(chargedAt), firstChargeAt: FIRST, partner, ...o })

  it('pays the percentage of the net charge, rounded down', () => {
    expect(at('2026-01-31T10:00:00Z')).toEqual({ netPaise: 49900, commissionPaise: 4990 })
    expect(at('2026-03-01T00:00:00Z', { chargePaise: 49999, refundedPaise: 100 })).toEqual({ netPaise: 49899, commissionPaise: 4989 })
    expect(at('2026-03-01T00:00:00Z', { partner: { ...partner, commissionPct: 12.5 }, chargePaise: 999 })).toEqual({ netPaise: 999, commissionPaise: 124 })
  })

  it('stops after commission_months from the first charge', () => {
    expect(at('2027-01-30T23:59:59Z')).not.toBeNull()
    expect(at('2027-01-31T10:00:00Z')).toBeNull()
    expect(at('2026-03-01T00:00:00Z', { partner: { ...partner, commissionMonths: 1 } })).toBeNull()
  })

  it('pays nothing for a paused partner, a charge before the first one, a fully refunded or tiny charge', () => {
    expect(at('2026-02-01T00:00:00Z', { partner: { ...partner, status: 'paused' } })).toBeNull()
    expect(at('2026-01-01T00:00:00Z')).toBeNull()
    expect(at('2026-02-01T00:00:00Z', { refundedPaise: 49900 })).toBeNull()
    expect(at('2026-02-01T00:00:00Z', { chargePaise: 5 })).toBeNull()
  })
})

describe('monthsLeft', () => {
  it('counts a part month, ends at 0 and is null before a first payment', () => {
    const first = new Date('2026-01-15T00:00:00Z')
    expect(monthsLeft(null, 12, new Date('2026-06-01T00:00:00Z'))).toBeNull()
    expect(monthsLeft(first, 12, first)).toBe(12)
    expect(monthsLeft(first, 12, new Date('2026-03-15T00:00:00Z'))).toBe(10)
    expect(monthsLeft(first, 12, new Date('2026-03-20T00:00:00Z'))).toBe(10)
    expect(monthsLeft(first, 12, new Date('2027-01-15T00:00:00Z'))).toBe(0)
  })
})

describe('allocatePayout', () => {
  const accrued = [{ id: 'a', commissionPaise: 3000 }, { id: 'b', commissionPaise: 2000 }, { id: 'c', commissionPaise: 4000 }]
  it('settles the oldest commissions the amount covers in full, and splits none', () => {
    expect(allocatePayout(accrued, 5000)).toEqual({ ids: ['a', 'b'], coveredPaise: 5000 })
    expect(allocatePayout(accrued, 4999)).toEqual({ ids: ['a'], coveredPaise: 3000 })
    expect(allocatePayout(accrued, 2999)).toEqual({ ids: [], coveredPaise: 0 })
    expect(allocatePayout(accrued, 9000)).toEqual({ ids: ['a', 'b', 'c'], coveredPaise: 9000 })
    expect(allocatePayout([], 100)).toEqual({ ids: [], coveredPaise: 0 })
  })
})
