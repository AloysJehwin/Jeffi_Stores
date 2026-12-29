import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog } from '@/lib/compute/spec'

// One item's price with its currency (lib/region/item-price.ts), read from the price book.
const state = vi.hoisted(() => ({ country: 'IN' as string | null, money: new Map<string, unknown>(), calls: [] as unknown[][] }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: async (sql: string) => ({ rows: sql.includes('FROM tenants') ? [{ country: state.country }] : [] }) }),
}))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: async () => undefined }))
vi.mock('@/lib/billing/requested-addons', () => ({ addonPrices: async () => [{ id: 'messaging', priceInr: 499 }] }))
vi.mock('@controller/lib/compute/catalog', () => ({ getCatalog: async () => catalog, computePlans: async () => [], planCompute: async () => null }))
vi.mock('@controller/lib/region/country-prices', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/region/country-prices')>()
  return {
    ...real,
    countryMoney: async (country: string, opts: { tenantId?: string | null } = {}) => {
      state.calls.push([country, opts])
      return (state.money.get(opts.tenantId ? `${country}:${opts.tenantId}` : country) as typeof real.RUPEES | undefined) ?? real.RUPEES
    },
  }
})

import { SHOWCASE_ITEMS, SHOWCASE_PRICES_INR, localMonthly, localUnit, type CountryPriceRule } from '@jeffi/pricing'
import { SHOWCASE_MULTILINGUAL_PRICE_INR, SHOWCASE_PICTURE_PRICE_INR, SHOWCASE_PRICE_INR, SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'
import { CORRECTION_PRICE_INR } from '@controller/lib/site-studio/allowance'
import { moneyOf } from '@controller/lib/region/country-prices'
import { itemPriceFor, type PriceItemId } from '@controller/lib/region/item-price'

const catalog = { prices: [], settings: { gstRate: 0.18 } } as unknown as Catalog
const US: CountryPriceRule = { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole', planPrices: {} }

beforeEach(() => {
  state.country = 'IN'
  state.money.clear()
  state.calls = []
})

describe('the price of one item', () => {
  it("gives India's Showcase prices in rupees, GST in them", async () => {
    for (const id of SHOWCASE_ITEMS) expect(await itemPriceFor(id)).toEqual({ amount: SHOWCASE_PRICES_INR[id], currency: 'INR' })
    expect(await itemPriceFor('messaging', { country: 'in' })).toEqual({ amount: 499, currency: 'INR' })
    expect(await itemPriceFor('nothing' as PriceItemId)).toBeNull()
  })

  it("matches the old constants until every caller has moved over", () => {
    expect(SHOWCASE_PRICES_INR).toEqual({
      showcase_site: SHOWCASE_PRICE_INR,
      showcase_multilingual: SHOWCASE_MULTILINGUAL_PRICE_INR,
      showcase_redesign: SHOWCASE_REDESIGN_PRICE_INR,
      showcase_picture: SHOWCASE_PICTURE_PRICE_INR,
      studio_change: CORRECTION_PRICE_INR,
    })
  })

  it("reads a workspace's country and the version it pays", async () => {
    state.country = 'US'
    state.money.set('US:t1', moneyOf(US))
    expect(await itemPriceFor('showcase_picture', { tenantId: 't1' })).toEqual({ amount: localUnit(US, 20), currency: 'USD' })
    expect(await itemPriceFor('showcase_site', { tenantId: 't1' })).toEqual({ amount: localMonthly(US, 200), currency: 'USD' })
    expect(state.calls).toContainEqual(['US', { tenantId: 't1' }])
    state.money.set('US', moneyOf({ ...US, itemPrices: { showcase_site: 3 } }))
    expect(await itemPriceFor('showcase_site', { country: 'US' })).toEqual({ amount: 3, currency: 'USD' })
  })

  it('stays in rupees abroad while the country has no prices billing can charge', async () => {
    expect(await itemPriceFor('showcase_site', { country: 'DE' })).toEqual({ amount: 200, currency: 'INR' })
    state.country = 'FR'
    expect(await itemPriceFor('studio_change', { tenantId: 't2' })).toEqual({ amount: 20, currency: 'INR' })
  })
})
