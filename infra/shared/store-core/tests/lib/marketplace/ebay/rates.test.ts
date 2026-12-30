import { describe, it, expect } from 'vitest'
import { AdapterUnavailableError } from '@/lib/marketplace/adapter'
import { ebayRateSource, parseTypedRates } from '@/lib/marketplace/ebay/rates'

const dollarOnly = async (from: string, to: string) => {
  if (from === to) return 1
  if (from === 'USD' && to === 'INR') return 84
  throw new Error('no rate')
}

describe('eBay exchange rates', () => {
  it('takes the day\'s rate first, then the one staff typed', async () => {
    const rate = ebayRateSource({ typed_rates: JSON.stringify({ EUR: { rate: 90.5, on: '2026-12-26' }, USD: { rate: 99 } }) }, dollarOnly)
    expect(await rate('USD', 'INR')).toBe(84)
    expect(await rate('EUR', 'INR')).toBe(90.5)
  })

  it('keeps an order without a rate to read again, and says which rate to type', async () => {
    const err = await ebayRateSource({}, dollarOnly)('GBP', 'INR').catch(e => e)
    expect(err).toBeInstanceOf(AdapterUnavailableError)
    expect(err.message).toBe('There is no exchange rate from GBP to INR, so this eBay order is kept and read again. Type a rate for GBP in the eBay settings.')
  })

  it('reads only well-formed typed rates', () => {
    expect(parseTypedRates('{"EUR":{"rate":"91"},"eur":{"rate":1},"GBP":{"rate":0}}')).toEqual({ EUR: { rate: 91, on: null } })
    expect(parseTypedRates('nonsense')).toEqual({})
  })
})
