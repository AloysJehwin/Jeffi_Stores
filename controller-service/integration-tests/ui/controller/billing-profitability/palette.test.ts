import { describe, it, expect } from 'vitest'
import { inr, pctOf, plural, profitHref } from '@controller/app/(controller)/controller/billing/_components/profitability/palette'

describe('inr', () => {
  it('rounds to whole rupees from 100 up', () => {
    expect(inr(125000)).toBe('Rs 1,25,000')
    expect(inr(100)).toBe('Rs 100')
    expect(inr(100.4)).toBe('Rs 100')
  })

  it('keeps paise below 100, and whole numbers plain', () => {
    expect(inr(99.5)).toBe('Rs 99.50')
    expect(inr(0.456)).toBe('Rs 0.46')
    expect(inr(5)).toBe('Rs 5')
    expect(inr(0)).toBe('Rs 0')
  })

  it('uses a real minus sign for negatives, never for a zero that rounds away', () => {
    expect(inr(-250)).toBe('−Rs 250')
    expect(inr(-12.5)).toBe('−Rs 12.50')
    expect(inr(-0.004)).toBe('Rs 0.00')
  })

  it('is a dash for null, undefined and NaN', () => {
    expect(inr(null)).toBe('–')
    expect(inr(undefined)).toBe('–')
    expect(inr(NaN)).toBe('–')
    expect(inr(Infinity)).toBe('–')
  })
})

describe('pctOf', () => {
  it('turns a fraction into a percent', () => {
    expect(pctOf(0.384)).toBe('38%')
    expect(pctOf(0.384, 1)).toBe('38.4%')
    expect(pctOf(0)).toBe('0%')
    expect(pctOf(-4.5)).toBe('−450%')
    expect(pctOf(-0.001)).toBe('0%')
  })

  it('is a dash without a usable value', () => {
    expect(pctOf(null)).toBe('–')
    expect(pctOf(undefined)).toBe('–')
    expect(pctOf(NaN)).toBe('–')
  })
})

describe('plural', () => {
  it('is singular only for one', () => {
    expect(plural(1, 'top-up')).toBe('1 top-up')
    expect(plural(3, 'top-up')).toBe('3 top-ups')
    expect(plural(0, 'top-up')).toBe('0 top-ups')
  })

  it('groups thousands the Indian way', () => {
    expect(plural(125000, 'call')).toBe('1,25,000 calls')
  })
})

describe('profitHref', () => {
  it('keeps the tenant and the period', () => {
    expect(profitHref({ from: '2026-11-01', to: '2026-11-07' }, 'abc')).toBe('/billing/profitability?tenant=abc&from=2026-11-01&to=2026-11-07')
  })

  it('omits the tenant for all stores', () => {
    expect(profitHref({ from: '2026-11-01', to: '2026-11-07' })).toBe('/billing/profitability?from=2026-11-01&to=2026-11-07')
    expect(profitHref({ from: '2026-11-01', to: '2026-11-07' }, null)).toBe('/billing/profitability?from=2026-11-01&to=2026-11-07')
  })

  it('keeps a lone bound', () => {
    expect(profitHref({ from: '2026-11-01' })).toBe('/billing/profitability?from=2026-11-01')
  })

  it('is the bare path with nothing to keep', () => {
    expect(profitHref({})).toBe('/billing/profitability')
  })
})
