import { describe, it, expect } from 'vitest'
import { rs, rsCompact, numStr, pctStr, hoursStr, daysStr, changeStr, delta, signLabel, signOf, signed } from '@/components/admin/kit/format'

// Plain formatters (en-IN). Pure functions — no DOM, just the exact strings the dashboard shows.

describe('rs / rsCompact / numStr', () => {
  it('rounds and groups rupees in Indian digits', () => {
    expect(rs(1234567)).toBe('Rs 12,34,567')
    expect(rs(99.6)).toBe('Rs 100')
  })

  it('rsCompact uses Cr above 1e7 and L above 1e5', () => {
    expect(rsCompact(25000000)).toBe('Rs 2.50 Cr')
    expect(rsCompact(250000)).toBe('Rs 2.50 L')
    expect(rsCompact(5000)).toBe('Rs 5,000')
  })

  it('writes a currency with its sign, rupees too; only without one it reads Rs', () => {
    expect(rs(1234567, 'INR')).toBe('₹12,34,567')
    expect(rsCompact(25000000, 'INR')).toBe('₹2.50 Cr')
    expect(rsCompact(250000, 'INR')).toBe('₹2.50 L')
    expect(rsCompact(5000, 'INR')).toBe('₹5,000')
    expect(rs(1234567, 'EUR')).toBe('€1,234,567')
  })

  it('puts the store\'s sign into a label written with the rupee sign', () => {
    expect(signLabel('Minimum order (₹)')).toBe('Minimum order (₹)')
    expect(signLabel('Minimum order (₹)', 'EUR')).toBe('Minimum order (€)')
    expect(signLabel('₹500 to ₹999', 'EUR')).toBe('€500 to €999')
    expect(signLabel('Weight (kg)', 'EUR')).toBe('Weight (kg)')
  })

  it('numStr groups a plain number', () => {
    expect(numStr(1234567)).toBe('12,34,567')
  })
})

describe('pctStr / hoursStr / daysStr', () => {
  it('pctStr renders n/a for null and a fixed-digit percent otherwise', () => {
    expect(pctStr(null)).toBe('n/a')
    expect(pctStr(12.345)).toBe('12.3%')
    expect(pctStr(12.345, 2)).toBe('12.35%')
  })

  it('hoursStr switches minutes / hours / days by magnitude', () => {
    expect(hoursStr(null)).toBe('n/a')
    expect(hoursStr(0.5)).toBe('30 min')
    expect(hoursStr(5)).toBe('5.0 h')
    expect(hoursStr(72)).toBe('3.0 d')
  })

  it('daysStr switches hours / days by magnitude', () => {
    expect(daysStr(null)).toBe('n/a')
    expect(daysStr(0.5)).toBe('12 h')
    expect(daysStr(3)).toBe('3.0 d')
  })
})

describe('changeStr', () => {
  it('writes a change with one decimal', () => {
    expect(changeStr(12.54)).toBe('12.5%')
    expect(changeStr(-3)).toBe('-3.0%')
    expect(changeStr(20, { plus: true })).toBe('+20.0%')
    expect(changeStr(8, { digits: 0 })).toBe('8%')
  })

  it('says only "more than 999%" from 1,000 on, up or down', () => {
    expect(changeStr(999.9)).toBe('999.9%')
    expect(changeStr(999.96)).toBe('>999%')
    expect(changeStr(1000)).toBe('>999%')
    expect(changeStr(155849.5, { plus: true })).toBe('>999%')
    expect(changeStr(-2400)).toBe('<-999%')
  })
})

describe('delta', () => {
  it('returns null when either value is null or prev is zero', () => {
    expect(delta(null, 10)).toBeNull()
    expect(delta(10, null)).toBeNull()
    expect(delta(10, 0)).toBeNull()
  })

  it('returns the whole-percent change', () => {
    expect(delta(150, 100)).toBe(50)
    expect(delta(80, 100)).toBe(-20)
  })
})

describe('signOf / signed', () => {
  it('reads as rupees with no currency, as before', () => {
    expect(signOf()).toBe('₹')
    expect(signed(1234567.5)).toBe('₹12,34,567.5')
  })

  it("uses another currency's sign and grouping; a letter sign keeps its space", () => {
    expect(signOf('EUR')).toBe('€')
    expect(signed(1234567.5, 'EUR')).toBe('€1,234,567.5')
    expect(signed(12.5, 'EUR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })).toBe('€12.50')
    expect(signed(99, 'CHF')).toBe('CHF 99')
  })
})
