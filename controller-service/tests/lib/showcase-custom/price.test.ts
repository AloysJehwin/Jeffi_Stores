// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// The custom design's price: an amount with its currency, read from the price book in one place, recorded and shown as it
// is, never converted; yen has no decimals.

const item = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/region/item-price', () => ({ itemPriceFor: item }))

import { customPrice, takenAs } from '@controller/lib/showcase-custom/price'
import { priceText } from '@controller/lib/showcase-custom/price-text'

const USD = { amount: 2.49, currency: 'USD' }

describe('custom design price', () => {
  it('is the price book’s for the workspace that pays', async () => {
    item.mockResolvedValueOnce({ amount: 199, currency: 'INR' }).mockResolvedValueOnce(USD).mockResolvedValueOnce(null)
    expect(await customPrice(null)).toEqual({ amount: 199, currency: 'INR' })
    expect(await customPrice('t-1')).toEqual(USD)
    expect(await customPrice('t-2')).toBeNull()
    expect(item.mock.calls).toEqual([['showcase_redesign', { tenantId: null }], ['showcase_redesign', { tenantId: 't-1' }], ['showcase_redesign', { tenantId: 't-2' }]])
  })

  it('is recorded in rupees as the ledger gave it, in another currency as it was confirmed', () => {
    expect(takenAs({ amount: 199, currency: 'INR' }, 199)).toEqual({ amount: 199, currency: 'INR' })
    expect(takenAs({ amount: 199, currency: 'INR' }, 0)).toEqual({ amount: 0, currency: 'INR' })
    // A try from before prices had a currency.
    expect(takenAs(null, 150)).toEqual({ amount: 150, currency: 'INR' })
    expect(takenAs(USD, 188.64)).toEqual(USD)
    expect(takenAs(USD, 0)).toEqual({ amount: 0, currency: 'USD' })
  })

  it('is shown in its own currency: rupees and yen whole, dollars with cents', () => {
    expect(priceText({ amount: 199, currency: 'INR' }, 'en')).toBe('₹199')
    expect(priceText({ amount: 380, currency: 'JPY' }, 'en')).toBe('¥380')
    expect(priceText({ amount: 2.49, currency: 'USD' }, 'en')).toBe('$2.49')
    expect(priceText({ amount: 3, currency: 'USD' }, 'en')).toBe('$3')
  })
})
