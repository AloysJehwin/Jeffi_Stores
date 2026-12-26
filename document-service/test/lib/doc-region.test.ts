import { describe, it, expect, vi } from 'vitest'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { addressLine, amountFormat, chargesGst, columnDay, dayAtNoon, documentDay, fittedSize, numberLocale, pageMoney, paperMoney, quantityFormat, tallyDate, withCountry } from '../../src/lib/doc-region'

// 20:00 UTC on 31 Dec: still 31 Dec in Berlin, already 1 Jan in India.
const AT = '2026-12-31T20:00:00Z'

describe('documentDay', () => {
  it('keeps a calendar day, reads a moment or today on the store clock', () => {
    expect(documentDay('2026-10-14', 'America/Los_Angeles')).toBe('2026-10-14')
    expect(documentDay(AT, 'Europe/Berlin')).toBe('2026-12-31')
    expect(documentDay(AT, 'Asia/Kolkata')).toBe('2027-01-01')
    expect(documentDay(new Date(AT), 'America/New_York')).toBe('2026-12-31')
    expect(documentDay('not a date', 'Asia/Kolkata')).toBe('not a date')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(AT))
      expect(documentDay(undefined, 'Europe/Berlin')).toBe('2026-12-31')
      expect(documentDay(null, 'Asia/Kolkata')).toBe('2027-01-01')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('columnDay', () => {
  it("reads a DATE column's day the same in every zone, and leaves what is no date", () => {
    expect(columnDay('2026-12-24')).toBe('2026-12-24')
    expect(columnDay(new Date('2026-12-24T00:00:00Z'))).toBe('2026-12-24')
    expect(columnDay(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24')
    expect(columnDay('soon')).toBe('soon')
  })
})

describe('dayAtNoon', () => {
  it("is noon of the day in the store's zone, which reads back as that day there", () => {
    const ny = dayAtNoon('2026-12-24', 'America/New_York') as Date
    expect(ny.toISOString()).toBe('2026-12-24T17:00:00.000Z')
    expect(documentDay(ny, 'America/New_York')).toBe('2026-12-24')
    expect((dayAtNoon('2026-12-24', 'Europe/Berlin') as Date).toISOString()).toBe('2026-12-24T11:00:00.000Z')
    expect((dayAtNoon('2026-12-24', 'Pacific/Kiritimati') as Date).toISOString()).toBe('2026-12-23T22:00:00.000Z')
  })

  it('leaves what is no calendar day, or has no zone to place it in, as given', () => {
    expect(dayAtNoon('soon', 'Europe/Berlin')).toBe('soon')
    expect(dayAtNoon('2026-02-30', 'Europe/Berlin')).toBe('2026-02-30')
    expect(dayAtNoon('2026-12-24', 'Mars/Olympus')).toBe('2026-12-24')
  })
})

describe('chargesGst', () => {
  it('is Indian GST only', () => {
    expect(chargesGst(INDIA_REGION)).toBe(true)
    expect(chargesGst(defaultsForCountry('DE'))).toBe(false)
    expect(chargesGst({ taxRegime: 'simple' })).toBe(false)
  })
})

describe('amountFormat', () => {
  it("keeps INR's lakh grouping and gives other currencies their own digits", () => {
    expect(amountFormat('INR')(123456.5)).toBe('1,23,456.50')
    expect(amountFormat('EUR')(123456.5)).toBe('123,456.50')
    expect(amountFormat('JPY')(1234.5)).toBe('1,235')
  })
})

describe("a paper's numbers in its own language", () => {
  it('writes them as the shop does in a store abroad; English papers and an Indian store\'s print as before', () => {
    expect(numberLocale('de', 'DE')).toBe('de')
    expect(numberLocale('de', INDIA_REGION.country)).toBe('en')
    expect(amountFormat('EUR', 'de')(12345678.9)).toBe('12.345.678,90')
    expect(amountFormat('EUR', 'en')(12345678.9)).toBe('12,345,678.90')
    // The rupee keeps its lakhs in every language.
    expect(amountFormat('INR', 'de')(123456.5)).toBe('1,23,456.50')
    expect(pageMoney('EUR', 'de')(899)).toBe('899,00\u00a0€')
    expect(pageMoney('EUR', 'de')(-12.5)).toBe('-12,50\u00a0€')
    expect(pageMoney('EUR')(899)).toBe('€899.00')
    expect(quantityFormat('EUR', 'de')(1.5, 3)).toBe('1,500')
    expect(quantityFormat('EUR', 'de')(1500)).toBe('1.500')
    expect(quantityFormat('EUR')(1.5, 3)).toBe('1.500')
    expect(paperMoney('EUR', 'EUR', 'de')(913.2)).toBe('913,20\u00a0€')
    expect(paperMoney('EUR', 'EUR', 'en')(913.2)).toBe('EUR 913.20')
    expect(paperMoney('INR', 'Rs.', 'en')(123456.5)).toBe('Rs. 1,23,456.50')
    // A PDF draws no marks that steer a screen's text direction.
    expect(paperMoney('EUR', 'EUR', 'ar')(899)).toBe('899.00\u00a0€')
  })

  it('gives a long figure a smaller size until it fits its column, and leaves a short one alone', () => {
    const doc = { fontSize: vi.fn(), widthOfString: (s: string) => s.length * 5 }
    expect(fittedSize(doc, '1.129,00 €', 56, 9)).toBe(9)
    expect(fittedSize(doc, '12.345.678,90 €', 56, 9)).toBe(6.7)
    expect(doc.fontSize).toHaveBeenLastCalledWith(9)
  })
})

describe('tallyDate', () => {
  it('writes the invoice and quotation forms of a day, and leaves what is no day', () => {
    expect(tallyDate('2026-12-05')).toBe('5-Dec-26')
    expect(tallyDate('2026-12-05', true)).toBe('05-Dec-2026')
    expect(tallyDate('2026-12-05T10:00:00Z')).toBe('2026-12-05T10:00:00Z')
  })
})

describe('withCountry', () => {
  it('closes an address abroad with its country, once, and leaves an Indian one as typed', () => {
    const india = ['12 MG Road', 'Raipur', 'Chhattisgarh 492001']
    expect(withCountry(india, 'IN')).toBe(india)
    expect(withCountry(['Hauptstraße 5', '10115 Berlin'], 'DE')).toEqual(['Hauptstraße 5', '10115 Berlin', 'Germany'])
    expect(withCountry(['Hauptstraße 5', '10115 Berlin', 'germany'], 'DE')).toEqual(['Hauptstraße 5', '10115 Berlin', 'germany'])
    expect(withCountry(['1 Main St', 'US'], 'US')).toEqual(['1 Main St', 'US'])
    expect(withCountry([], 'DE')).toEqual([])
  })
})

describe('addressLine', () => {
  it('keeps an Indian address exactly as typed and closes one abroad with its country', () => {
    expect(addressLine('Station Road,Raipur ', 'IN')).toBe('Station Road,Raipur ')
    expect(addressLine('Hauptstraße 5, 10115 Berlin', 'DE')).toBe('Hauptstraße 5, 10115 Berlin, Germany')
    expect(addressLine('Hauptstraße 5, 10115 Berlin, Germany', 'DE')).toBe('Hauptstraße 5, 10115 Berlin, Germany')
    expect(addressLine('', 'DE')).toBe('')
  })
})
