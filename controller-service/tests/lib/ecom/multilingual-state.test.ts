import { beforeEach, describe, expect, it, vi } from 'vitest'

// The languages add-on of a site: where its line stands and what a month of it costs the workspace that pays.

const h = vi.hoisted(() => ({ prices: vi.fn(), payer: vi.fn(), line: vi.fn() }))
vi.mock('@/lib/showcase/multilingual', () => ({ showcaseMultilingualActive: async () => true }))
vi.mock('@controller/lib/billing/subscription', () => ({ currentSubscription: async () => ({ status: 'active' }), isPaying: (s: { status: string } | null) => s?.status === 'active', lineBillingState: h.line }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: h.payer }))
vi.mock('@controller/lib/region/showcase-prices', () => ({ showcasePrices: h.prices }))

import { multilingualState } from '@controller/lib/ecom/multilingual-state'

const site = { id: 's1', tenantId: 't1', ownerId: 'o1', business: { name: 'Acme' } }
const line = { lineStatus: 'active', endsAt: null, checkoutUrl: null }
const book = (currency: string, [amount, text]: [number, string]) => {
  const other = { money: { amount: 1, currency }, text: 'x' }
  return { showcase_site: other, showcase_multilingual: { money: { amount, currency }, text }, showcase_redesign: other, showcase_picture: other, studio_change: other }
}
const INDIA = { priceInr: 99, price: { amount: 99, currency: 'INR', text: '₹99' } }

beforeEach(() => {
  h.payer.mockReset().mockResolvedValue('t1')
  h.line.mockReset().mockResolvedValue(line)
  h.prices.mockReset().mockResolvedValue(book('INR', [99, '₹99']))
})

describe('multilingualState', () => {
  it('is India’s ₹99, before a site has a workspace too', async () => {
    expect(await multilingualState(site)).toEqual({ ...line, ...INDIA, active: true, canAdd: true })
    expect(h.prices).toHaveBeenCalledWith({ tenantId: 't1' }, 'en')
    h.payer.mockResolvedValue(null)
    expect(await multilingualState({ ...site, tenantId: null })).toEqual({ ...INDIA, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false })
  })

  it('is a country’s own price in its currency, and rupees there while billing abroad is off', async () => {
    h.prices.mockResolvedValue(book('USD', [1.5, '$1.50']))
    expect(await multilingualState(site)).toMatchObject({ priceInr: 99, price: { amount: 1.5, currency: 'USD', text: '$1.50' }, active: true })
    h.prices.mockResolvedValue(book('INR', [99, '₹99']))
    expect(await multilingualState(site)).toMatchObject(INDIA)
  })
})
