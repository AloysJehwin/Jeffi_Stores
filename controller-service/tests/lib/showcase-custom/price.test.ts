// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// The custom design's price: an amount with its currency, read in one place, compared and shown as it is, never
// converted; yen has no decimals.

const wallet = vi.hoisted(() => ({ currency: 'jpy ' as string | null }))
vi.mock('@/lib/payments/wallet', () => ({ getWalletBalance: vi.fn(async () => (wallet.currency === null ? Promise.reject(new Error('away')) : { balance: 5000, currency: wallet.currency })) }))

import { cleanPrice, customPrice, inCurrency, samePrice, walletCurrency } from '@controller/lib/showcase-custom/price'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import { SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'

describe('custom design price', () => {
  it('is read in one place, in rupees until the price book is there', async () => {
    expect(await customPrice('t-1')).toEqual({ amount: SHOWCASE_REDESIGN_PRICE_INR, currency: 'INR' })
    expect(await walletCurrency('t-1')).toBe('JPY')
    wallet.currency = null
    expect(await walletCurrency('t-1')).toBeNull()
  })

  it('takes only a whole price from the page, and compares amount and currency', () => {
    expect(cleanPrice({ amount: 2.494, currency: 'usd' })).toEqual({ amount: 2.49, currency: 'USD' })
    expect(cleanPrice({ amount: 380.4, currency: 'JPY' })).toEqual({ amount: 380, currency: 'JPY' })
    for (const bad of [null, 199, { amount: 0, currency: 'INR' }, { amount: -5, currency: 'INR' }, { amount: 199, currency: 'RUPEE' }, { amount: Number.NaN, currency: 'INR' }]) expect(cleanPrice(bad)).toBeNull()
    expect(samePrice({ amount: 199, currency: 'INR' }, { amount: 199.001, currency: 'INR' })).toBe(true)
    expect(samePrice({ amount: 199, currency: 'INR' }, { amount: 199, currency: 'USD' })).toBe(false)
    expect(samePrice({ amount: 199, currency: 'INR' }, null)).toBe(false)
    expect(inCurrency(380.6, 'JPY')).toEqual({ amount: 381, currency: 'JPY' })
  })

  it('is shown in its own currency: rupees and yen whole, dollars with cents', () => {
    expect(priceText({ amount: 199, currency: 'INR' }, 'en')).toBe('₹199')
    expect(priceText({ amount: 380, currency: 'JPY' }, 'en')).toBe('¥380')
    expect(priceText({ amount: 2.49, currency: 'USD' }, 'en')).toBe('$2.49')
    expect(priceText({ amount: 3, currency: 'USD' }, 'en')).toBe('$3')
  })
})
