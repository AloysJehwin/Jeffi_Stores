import { afterEach, describe, expect, it, vi } from 'vitest'
import { addressLine, amountFormat, chargesGst, documentDay, priceText } from '@/lib/documents/doc-region'

afterEach(() => {
  vi.useRealTimers()
})

describe('documentDay', () => {
  it('keeps a plain day and puts a moment on the store calendar', () => {
    expect(documentDay('2026-12-31', 'Asia/Kolkata')).toBe('2026-12-31')
    expect(documentDay('2026-12-31', 'America/New_York')).toBe('2026-12-31')
    expect(documentDay('2026-12-31T20:00:00Z', 'Asia/Kolkata')).toBe('2027-01-01')
    expect(documentDay('2026-12-31T20:00:00Z', 'Europe/Berlin')).toBe('2026-12-31')
    expect(documentDay(new Date('2026-12-31T20:00:00Z'), 'Asia/Kolkata')).toBe('2027-01-01')
  })

  it('takes today in the store zone when there is no value, and leaves a bad value as given', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    expect(documentDay(null, 'Asia/Kolkata')).toBe('2027-01-01')
    expect(documentDay(undefined, 'Europe/Berlin')).toBe('2026-12-31')
    expect(documentDay('not a date', 'Asia/Kolkata')).toBe('not a date')
  })
})

describe('chargesGst', () => {
  it('is true only under Indian GST', () => {
    expect(chargesGst({ taxRegime: 'in_gst' })).toBe(true)
    expect(chargesGst({ taxRegime: 'none' })).toBe(false)
    expect(chargesGst({ taxRegime: 'simple' })).toBe(false)
  })
})

describe('amountFormat', () => {
  it('groups and rounds each currency its own way', () => {
    expect(amountFormat('INR')(123456)).toBe('1,23,456.00')
    expect(amountFormat('EUR')(123456)).toBe('123,456.00')
    expect(amountFormat('JPY')(1234.5)).toBe('1,235')
  })
})

describe('priceText', () => {
  it('prints rupees with the paper mark, as before, and other currencies after their code', () => {
    expect(priceText('INR', 'Rs.')(123456)).toBe('Rs.1,23,456.00')
    expect(priceText('INR', 'Rs. ')(1000)).toBe('Rs. 1,000.00')
    expect(priceText('EUR', 'Rs.')(1000)).toBe('EUR 1,000.00')
    expect(priceText('USD', 'Rs. ')(5)).toBe('USD 5.00')
  })
})

describe('addressLine', () => {
  it('leaves an Indian address as typed', () => {
    expect(addressLine('Station Road, Raipur, CG 492001', 'IN')).toBe('Station Road, Raipur, CG 492001')
  })

  it('ends an address abroad with its country, once', () => {
    expect(addressLine('Unter den Linden 1, 10117 Berlin', 'DE')).toBe('Unter den Linden 1, 10117 Berlin, Germany')
    expect(addressLine('Unter den Linden 1, 10117 Berlin, Germany', 'DE')).toBe('Unter den Linden 1, 10117 Berlin, Germany')
    expect(addressLine('Unter den Linden 1, 10117 Berlin, DE', 'DE')).toBe('Unter den Linden 1, 10117 Berlin, DE')
    expect(addressLine('', 'DE')).toBe('')
  })
})
