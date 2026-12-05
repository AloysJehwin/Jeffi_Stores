import { describe, it, expect } from 'vitest'
import {
  createFormatters, formatDate, formatList, formatMoney, formatNumber, formatPercent, formatRelativeTime, pluralCategory,
} from '../src'

// 20:45 UTC is the next day in India.
const AT = new Date('2026-03-04T20:45:00Z')

describe('formatters', () => {
  it('writes money and numbers with Indian grouping in every language', () => {
    expect(formatMoney(1234567.5)).toBe('₹12,34,567.50')
    expect(formatMoney(1234567.5, { fractionDigits: 0 })).toBe('₹12,34,568')
    expect(formatMoney(5, { currency: 'USD' })).toContain('5.00')
    expect(formatNumber(1234567)).toBe('12,34,567')
    expect(formatPercent(0.18)).toBe('18%')
  })

  it('writes dates in India time with Latin digits', () => {
    expect(formatDate(AT)).toBe('05 Mar 2026')
    expect(formatDate(AT.toISOString(), 'hi')).toContain('2026')
    expect(formatDate(AT, 'mr')).toContain('05')
    expect(formatDate(AT, 'en', { day: 'numeric' }, 'UTC')).toBe('4')
    expect(formatDate('not a date')).toBe('')
  })

  it('writes relative time in the largest sensible unit', () => {
    expect(formatRelativeTime('2026-03-03T20:45:00Z', 'en', AT)).toBe('yesterday')
    expect(formatRelativeTime('2026-03-04T23:45:00Z', 'en', AT)).toBe('in 3 hours')
    expect(formatRelativeTime('nope', 'en', AT)).toBe('')
  })

  it('joins lists and names plural categories', () => {
    expect(formatList(['A', 'B'])).toBe('A and B')
    expect(formatList(['A', 'B'], 'en', 'disjunction')).toBe('A or B')
    expect(pluralCategory(1)).toBe('one')
    expect(pluralCategory(0, 'hi')).toBe('one')
    expect(pluralCategory(0)).toBe('other')
  })

  it('binds a language, time zone and currency', () => {
    const f = createFormatters('en', { timeZone: 'UTC', currency: 'USD' })
    expect(f.money(2)).toContain('2.00')
    expect(f.money(2, { currency: 'INR' })).toBe('₹2.00')
    expect(f.date(AT)).toBe('04 Mar 2026')
    expect(f.time(AT)).toContain('8:45')
    expect(f.dateTime(AT)).toContain('2026')
    expect(f.relativeTime(AT, AT)).toBe('now')
    expect(f.list(['A'])).toBe('A')
    expect(f.plural(2)).toBe('other')
    expect(f.number(10)).toBe('10')
    expect(f.percent(1)).toBe('100%')
  })
})
