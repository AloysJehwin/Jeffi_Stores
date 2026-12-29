import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog } from '@/lib/compute/spec'

// The five Showcase prices as amount and text (lib/region/showcase-prices.ts), read once from the price book.
const state = vi.hoisted(() => ({ country: 'IN' as string | null, money: new Map<string, unknown>(), calls: [] as unknown[][] }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: async (sql: string) => ({ rows: sql.includes('FROM tenants') ? [{ country: state.country }] : [] }) }),
}))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: async () => undefined }))
vi.mock('@/lib/billing/requested-addons', () => ({ addonPrices: async () => [] }))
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
import { moneyOf } from '@controller/lib/region/country-prices'
import { showcasePrices } from '@controller/lib/region/showcase-prices'

const catalog = { prices: [], settings: { gstRate: 0.18 } } as unknown as Catalog
const US: CountryPriceRule = { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole', planPrices: {} }

beforeEach(() => {
  state.country = 'IN'
  state.money.clear()
  state.calls = []
})

describe('the five Showcase prices', () => {
  it("gives India's in rupees, as amount and text, months apart from one-off prices", async () => {
    const p = await showcasePrices({}, 'en')
    expect(Object.keys(p)).toEqual([...SHOWCASE_ITEMS])
    for (const id of SHOWCASE_ITEMS) expect(p[id].money).toEqual({ amount: SHOWCASE_PRICES_INR[id], currency: 'INR' })
    expect(p.showcase_redesign.text).toBe('₹199')
    expect(p.showcase_site.monthly && p.showcase_multilingual.monthly).toBe(true)
    expect(p.showcase_picture.monthly || p.showcase_redesign.monthly || p.studio_change.monthly).toBe(false)
    expect(p.studio_change.freePerWeek).toBe(1)
    expect(p.showcase_site.freePerWeek).toBeUndefined()
  })

  it("gives a store abroad its country's prices once they are billed, from the version it pays", async () => {
    state.country = 'US'
    state.money.set('US:t1', moneyOf({ ...US, itemPrices: { showcase_redesign: 2.5 } }))
    const p = await showcasePrices({ tenantId: 't1' }, 'en')
    expect(state.calls).toEqual([['US', { tenantId: 't1' }]])
    expect(p.showcase_redesign).toMatchObject({ money: { amount: 2.5, currency: 'USD' }, text: '$2.50' })
    expect(p.showcase_site.money).toEqual({ amount: localMonthly(US, 200), currency: 'USD' })
    expect(p.showcase_picture.money).toEqual({ amount: localUnit(US, 20), currency: 'USD' })
    expect(Object.values(p).every(x => x.money.currency === 'USD' && !x.text.includes('₹'))).toBe(true)
  })

  it('stays in rupees abroad while billing cannot charge the country', async () => {
    const p = await showcasePrices({ country: 'DE' })
    expect(p.showcase_site.money).toEqual({ amount: 200, currency: 'INR' })
  })
})
