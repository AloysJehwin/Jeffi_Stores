import { afterEach, describe, expect, it } from 'vitest'
import {
  ABROAD_COUNTRIES, DEFAULT_MESSAGE_PRICING, abroadPriceInr, countryList, countryOfNumber, messagePriceInr, messagePricing, senderCountries,
  normalizeMessagePricing, setMessagePricing, setUsdInr, smsParts,
} from '../src/index'

const rate = (n: number) => setUsdInr({ rate: n, source: 'test', fetchedAt: new Date().toISOString() })

describe('messages to other countries', () => {
  afterEach(() => setMessagePricing(null))

  it("charges the country's price in dollars at the day's rate, plus the margin", () => {
    rate(90)
    // $0.10719 × 90 = ₹9.6471, and 40% on top.
    expect(abroadPriceInr('sms', 'DE')).toBe(13.51)
    // Meta's $0.0415 and Amazon's $0.005.
    expect(abroadPriceInr('whatsapp', 'DE')).toBe(5.86)
    expect(abroadPriceInr('whatsapp', 'US')).toBe(0.96)
  })

  it('charges each part of a long SMS', () => {
    rate(90)
    expect(abroadPriceInr('sms', 'GB', 3)).toBe(18.9)
    expect(abroadPriceInr('whatsapp', 'GB', 3)).toBe(abroadPriceInr('whatsapp', 'GB'))
  })

  it('has no price for India, for a country that is not in the list, or for one set to nothing', () => {
    expect(abroadPriceInr('sms', 'IN')).toBeNull()
    expect(abroadPriceInr('sms', 'ZZ')).toBeNull()
    setMessagePricing({ abroad: { DE: { smsUsd: 0, whatsappUsd: 0 } } })
    expect(abroadPriceInr('sms', 'DE')).toBeNull()
    expect(abroadPriceInr('whatsapp', 'DE')).toBeNull()
  })

  it("keeps the staff's own prices and fills the rest from the list", () => {
    setMessagePricing({ abroad: { FR: { smsUsd: 0.09 } } as never })
    expect(messagePricing().abroad.FR).toEqual({ smsUsd: 0.09, whatsappUsd: 0.0226 })
    expect(messagePricing().abroad.DE).toEqual(DEFAULT_MESSAGE_PRICING.abroad.DE)
    expect(Object.keys(normalizeMessagePricing({ abroad: { XX: { smsUsd: 1, whatsappUsd: 1 } } }).abroad)).toEqual([...ABROAD_COUNTRIES])
  })

  it('leaves the prices in India as they are', () => {
    expect([messagePriceInr('sms'), messagePriceInr('whatsapp'), messagePriceInr('email')]).toEqual([9.8, 1.4, 0.07])
  })
})

describe('countryOfNumber', () => {
  it('finds the country by its calling code', () => {
    expect(['+4915112345678', '+447700900123', '+35315550123', '+42021234567', '+4232345678'].map(n => countryOfNumber(n))).toEqual(['DE', 'GB', 'IE', 'CZ', 'LI'])
    expect(countryOfNumber('+919876543210')).toBeNull()
    expect(countryOfNumber('015112345678')).toBeNull()
  })

  it('looks only among the countries asked for', () => {
    expect(countryOfNumber('+4915112345678', ['AT', 'FR'])).toBeNull()
    expect(countryOfNumber('+14165550123', ['US', 'CA'])).toBe('US')
    expect(countryOfNumber('+14165550123', ['CA'])).toBe('CA')
  })

  it('takes a Caribbean +1 number for neither the United States nor Canada', () => {
    expect(countryOfNumber('+18765550123')).toBeNull()
    expect(countryOfNumber('+12125550123', ['US'])).toBe('US')
  })
})

describe('countryList', () => {
  it('reads what a sender keeps, dropping what is not in the list', () => {
    expect(countryList('de, AT;, FR DE IN')).toEqual(['DE', 'AT', 'FR'])
    expect(countryList(undefined)).toEqual([])
  })
})

describe('smsParts', () => {
  it('counts 160 plain characters, or 70 with one outside GSM', () => {
    expect([smsParts('a'.repeat(160)), smsParts('a'.repeat(161)), smsParts('a'.repeat(306)), smsParts('a'.repeat(307))]).toEqual([1, 2, 2, 3])
    expect([smsParts('ż'.repeat(70)), smsParts('ż'.repeat(71))]).toEqual([1, 2])
    expect(smsParts('')).toBe(1)
  })

  it('counts a euro sign as two characters and keeps umlauts plain', () => {
    expect(smsParts('ü'.repeat(160))).toBe(1)
    expect(smsParts('€' + 'a'.repeat(158))).toBe(1)
    expect(smsParts('€' + 'a'.repeat(159))).toBe(2)
  })
})

describe('senderCountries', () => {
  const sms = { channel: 'sms', provider: 'aws', audience: 'customer', countries: 'DE, AT' }

  it('is the list of an Amazon SMS sender, and every country with a price for WhatsApp', () => {
    expect(senderCountries(sms)).toEqual(['DE', 'AT'])
    expect(senderCountries({ ...sms, channel: 'whatsapp', provider: 'meta', countries: undefined })).toEqual(ABROAD_COUNTRIES)
  })

  it("is none for India's senders, Twilio and the store's own WhatsApp inbox", () => {
    expect(senderCountries({ ...sms, countries: undefined })).toEqual([])
    expect(senderCountries({ ...sms, provider: 'twilio' })).toEqual([])
    expect(senderCountries({ ...sms, channel: 'whatsapp', audience: 'inbox' })).toEqual([])
  })
})
