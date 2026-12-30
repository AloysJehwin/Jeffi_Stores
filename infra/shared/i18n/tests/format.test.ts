import { describe, it, expect, vi } from 'vitest'
import {
  LOCALES, createFormatters, dateHint, formatDate, formatList, formatMoney, formatNumber, formatPercent, formatRelativeTime, pluralCategory,
  ibanIn, intlTag, shownAccount,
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

  it("shows how a date is written in the reader's letters and order", () => {
    const hints = Object.fromEntries(LOCALES.map(l => [l, dateHint(l)]))
    expect(hints).toMatchObject({ de: 'TT.MM.JJJJ', fr: 'jj/mm/aaaa', es: 'dd/mm/aaaa', pt: 'dd/mm/aaaa', id: 'hh/bb/tttt' })
    // English, and the languages with letters of their own.
    for (const l of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu', 'ar']) expect(hints[l], l).toBe('dd/mm/yyyy')
    expect(dateHint()).toBe('dd/mm/yyyy')
  })

  it('keeps the English hint in a browser that cannot name the fields', () => {
    const names = vi.spyOn(Intl, 'DisplayNames').mockImplementation(function () { throw new RangeError('type') })
    expect(dateHint('de')).toBe('dd/mm/yyyy')
    names.mockRestore()
  })

  it('prints a calendar day as that day in every zone', () => {
    for (const timeZone of ['America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Pacific/Auckland']) {
      const f = createFormatters('en', { timeZone })
      expect(f.date('2026-12-28'), timeZone).toBe('28 Dec 2026')
      expect(f.date('2026-12-28', { weekday: 'long' }), timeZone).toBe('Monday')
    }
    // A moment follows the zone, midnight UTC included; so does a day printed with a time.
    expect(createFormatters('en', { timeZone: 'America/New_York' }).date('2026-12-28T00:00:00.000Z')).toBe('27 Dec 2026')
    expect(createFormatters('en').time('2026-12-28')).toContain('5:30')
  })

  it("writes English as the store's country does, and India's as it always was", () => {
    // 07:06 in Berlin. Some browsers put a narrow space before am and pm.
    const when = (country?: string, locale = 'en') =>
      createFormatters(locale, { timeZone: 'Europe/Berlin', country }).dateTime('2026-12-26T06:06:00Z').replace(/\s/g, ' ')
    for (const country of ['DE', 'FR', 'GB', 'NL', 'BR', 'JP']) expect(when(country), country).toBe('26 Dec 2026, 07:06')
    // Australia, and two countries on am and pm that have no English of their own in Intl.
    for (const country of ['AU', 'SA', 'KR']) expect(when(country), country).toBe('26 Dec 2026, 7:06 am')
    expect(when('US')).toBe('Dec 26, 2026, 7:06 AM')
    for (const country of ['IN', undefined]) expect(when(country)).toBe('26 Dec 2026, 7:06 am')
    // Every other language keeps its own way, whatever the country.
    for (const country of ['DE', 'US', 'IN', undefined]) {
      expect(when(country, 'de')).toBe('26. Dez. 2026, 07:06')
      expect(when(country, 'hi')).toMatch(/^26 दिस॰ 2026, 7:06 am$/)
    }
    expect(['de', 'IN', '?', 'Germany'].map(country => intlTag('en', country))).toEqual(['en-GB', 'en-IN', 'en-GB', 'en-GB'])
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

  it('writes each currency with its own decimals, the Western way in English', () => {
    expect(formatMoney(1234.5, { currency: 'JPY' })).toBe('¥1,235')
    expect(formatMoney(1234.5, { currency: 'USD' })).toBe('$1,234.50')
    expect(formatMoney(1234.5, { currency: 'EUR' })).toBe('€1,234.50')
    expect(formatMoney(1234.5, { currency: 'GBP' })).toBe('£1,234.50')
    expect(formatMoney(1234567.5, { currency: 'USD' })).toBe('$1,234,567.50')
  })

  it('keeps rupees in Indian grouping in every language', () => {
    expect(formatMoney(1234567.5, { currency: 'INR' })).toBe('₹12,34,567.50')
    expect(formatMoney(1234567.5, { locale: 'hi' })).toBe('₹12,34,567.50')
    expect(formatMoney(1234567.5, { currency: 'inr', locale: 'ta' })).toBe('₹12,34,567.50')
    expect(formatMoney(1234.5, { fractionDigits: 1 })).toBe('₹1,234.5')
  })

  it('treats fractionDigits as a cap on the currency decimals', () => {
    expect(formatMoney(1234.5, { currency: 'USD', fractionDigits: 0 })).toBe('$1,235')
    expect(formatMoney(1234.567, { currency: 'USD', fractionDigits: 3 })).toBe('$1,234.567')
    expect(formatMoney(1234.5, { currency: 'JPY', fractionDigits: 2 })).toBe('¥1,234.5')
  })

  it('binds a store currency and zone to every amount, number and date', () => {
    const f = createFormatters('en', { currency: 'USD', timeZone: 'America/New_York' })
    expect(f.money(1234567.5)).toBe('$1,234,567.50')
    expect(f.money(1234.5, { fractionDigits: 0 })).toBe('$1,235')
    expect(f.money(2, { currency: undefined })).toBe('$2.00')
    expect(f.number(1234567)).toBe('1,234,567')
    expect(f.percent(0.185)).toBe('18.5%')
    // 15:45 on the 4th in New York, while India is already on the 5th.
    expect(f.date(AT)).toBe('04 Mar 2026')
    expect(f.time(AT)).toContain('3:45')
    expect(createFormatters('en', { currency: 'JPY' }).money(1234.5)).toBe('¥1,235')
    expect(createFormatters('hi', { currency: 'USD' }).money(1234567.5)).toBe('$12,34,567.50')
  })

  it('leaves Indian stores exactly as they were', () => {
    const f = createFormatters('en')
    expect(f.money(1234567.5)).toBe('₹12,34,567.50')
    expect(f.money(1234567.5, { fractionDigits: 0 })).toBe('₹12,34,568')
    expect(f.number(1234567)).toBe('12,34,567')
    expect(f.percent(0.18)).toBe('18%')
    expect(f.date(AT)).toBe('05 Mar 2026')
    expect(createFormatters('ta', { currency: 'INR', timeZone: 'Asia/Kolkata' }).money(1234567.5)).toBe('₹12,34,567.50')
  })
})

describe('shownAccount', () => {
  it('writes an IBAN in capitals in groups of four, and anything else as it was typed', () => {
    expect(shownAccount('de89 3704 0044 0532 0130 00')).toBe('DE89 3704 0044 0532 0130 00')
    expect(shownAccount('gb82west12345698765432')).toBe('GB82 WEST 1234 5698 7654 32')
    expect(ibanIn('de89 3704 0044 0532 0130 00')).toBe('DE89370400440532013000')
    // A wrong check digit, an Indian account number, an email.
    expect(shownAccount('de88 3704 0044 0532 0130 00')).toBe('de88 3704 0044 0532 0130 00')
    expect(shownAccount('50100123456789')).toBe('50100123456789')
    expect(shownAccount('pay@example.com')).toBe('pay@example.com')
    expect(ibanIn(null)).toBeNull()
  })
})
