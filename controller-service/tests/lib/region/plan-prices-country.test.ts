import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog, PriceRow } from '@/lib/compute/spec'

// The price book in a country's own currency (lib/region/country-prices.ts); plan-prices.test.ts has the rupee books.
const state = vi.hoisted(() => ({ coupons: [] as Record<string, unknown>[], money: new Map<string, unknown>(), calls: [] as unknown[][] }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: state.coupons }) }) }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: async () => undefined }))
vi.mock('@/lib/billing/requested-addons', () => ({ addonPrices: async () => [{ id: 'messaging', priceInr: 499 }, { id: 'ad_free', priceInr: 299 }] }))
vi.mock('@controller/lib/compute/catalog', () => ({
  getCatalog: async () => catalog,
  computePlans: async () => plans,
  planCompute: async (slug: string) => plans.find(p => p.slug === slug) ?? null,
}))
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

import { abroadPriceInr, localMonthly, localUnit, type CountryPriceRule } from '@jeffi/pricing'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { moneyOf } from '@controller/lib/region/country-prices'
import { planPricesFor } from '@controller/lib/region/plan-prices'
import { addonAmount, unitAmount } from '@controller/lib/region/plan-price-book'

const row = (code: string, kind: PriceRow['kind'], vcpu: number | null, memoryMib: number | null, h: number | null, hm: number | null, g: number | null, gm: number | null): PriceRow => ({
  code, kind, label: code, vcpu, memoryMib, usdHourly: h, usdHourlyMultiAz: hm, usdGbMonth: g, usdGbMonthMultiAz: gm, sellable: true, sort: 0,
})
const catalog: Catalog = {
  prices: [
    row('ec2:t4g.small', 'ec2', 2, 2048, 0.0168, null, null, null),
    row('ec2:t4g.medium', 'ec2', 2, 4096, 0.0336, null, null, null),
    row('ec2:t4g.large', 'ec2', 2, 8192, 0.0672, null, null, null),
    row('rds:db.t4g.micro', 'rds', 2, 1024, 0.016, 0.032, null, null),
    row('rds:db.t4g.small', 'rds', 2, 2048, 0.032, 0.065, null, null),
    row('rds_storage:gp3', 'rds_storage', null, null, null, null, 0.115, 0.23),
    row('ebs:gp3', 'ebs', null, null, null, null, 0.08, null),
  ],
  settings: {
    usdInr: 88, margin: 0.25, gstRate: 0.18, platformShareUsd: 3, rootVolumeGb: 20, poolNodeType: 't4g.medium', poolCapacity: 4, sharedDbClass: 'db.t4g.small',
    sharedDbCapacity: 8, sharedDbStorageGb: 10, sharedDbMaxConnections: 200, minPrepayDays: 30, graceDays: 3, ebsGp3UsdGbMonth: 0.08, snapshotUsdGbMonth: 0.05,
  },
}
const plans = [
  { slug: 'grow', name: 'Grow', tier: 2, monthlyPriceInr: 499, active: true, defaultPreset: 'small', minPreset: 'small', minPlacement: 'dedicated', advanced: true, infraMargin: 0.2 },
  { slug: 'starter', name: 'Starter', tier: 1, monthlyPriceInr: 199, active: true, defaultPreset: null, minPreset: null, minPlacement: 'pool', advanced: false },
]
const NOW = new Date('2026-12-29T10:00:00.000Z')
const US: CountryPriceRule = { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole', planPrices: { grow: { medium: 49 } } }
const r2 = (n: number) => Math.round(n * 100) / 100

beforeEach(() => {
  state.coupons = []
  state.money.clear()
  state.calls = []
})

describe('the price book in a country’s own currency', () => {
  it('prices every plan size, add-on and use in it, own prices first, a year as months', async () => {
    state.money.set('US', moneyOf(US))
    const [india, us] = await Promise.all([planPricesFor('IN', { now: NOW }), planPricesFor('US', { now: NOW })])
    expect(us).toMatchObject({ country: 'US', currency: 'USD', fx: { perInr: 0.010695, asOf: '2026-12-28' }, tax: { shown: false } })
    expect(JSON.parse(JSON.stringify(us))).toEqual(us)
    let compared = 0
    for (const p of us.plans) {
      for (const s of p.sizes) {
        const inr = india.plans.find(i => i.slug === p.slug)!.sizes.find(x => x.size === s.size)!
        const own = US.planPrices[p.slug]?.[s.size]
        expect(s.month).toEqual({ net: own ?? localMonthly(US, inr.month.total), tax: 0, total: own ?? localMonthly(US, inr.month.total) })
        expect(s.year.total).toBe(r2(s.month.total * YEARLY_MULTIPLIER))
        if (inr.dedicatedDb) expect(s.dedicatedDb?.month.total).toBe(localMonthly(US, inr.dedicatedDb.month.total))
        expect(Number.isInteger(s.month.total)).toBe(true)
        compared++
      }
    }
    expect(compared).toBeGreaterThan(2)
    expect(us.plans.find(p => p.slug === 'grow')!.sizes.find(s => s.size === 'medium')!.month.total).toBe(49)
    expect(addonAmount(us, 'ad_free')?.total).toBe(localMonthly(US, 299))
    expect(unitAmount(us, 'sms')).toBe(localUnit(US, abroadPriceInr('sms', 'US')!))
  })

  it("charges a country's own Showcase prices, the computed ones for the rest", async () => {
    state.money.set('US', moneyOf({ ...US, itemPrices: { showcase_site: 3, showcase_picture: 0.25 } }))
    const us = await planPricesFor('US', { now: NOW })
    expect(addonAmount(us, 'showcase_site')).toEqual({ net: 3, tax: 0, total: 3 })
    expect(addonAmount(us, 'showcase_multilingual')?.total).toBe(localMonthly(US, 99))
    expect(unitAmount(us, 'showcase_picture')).toBe(0.25)
    expect(unitAmount(us, 'showcase_redesign')).toBe(localUnit(US, 199))
  })

  it('offers no coupon in another currency, as its checkout holds none; in rupees abroad it does', async () => {
    state.money.set('US', moneyOf(US))
    state.coupons = [{
      id: 'W', code: 'WORLD', name: 'W', note: null, status: 'active', starts_at: null, ends_at: null, max_claims: null, use_within_days: null,
      audience: 'new', region: 'any', emails: null, offered: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', claims: 0,
      benefits: [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }],
    }]
    const us = await planPricesFor('US', { now: NOW })
    expect(us.offer).toBeNull()
    expect(us.plans.flatMap(p => p.sizes).some(s => s.offer)).toBe(false)
    state.money.delete('US')
    const rupees = await planPricesFor('US', { now: NOW })
    expect(rupees.offer?.code).toBe('WORLD')
    for (const s of rupees.plans.find(p => p.slug === 'grow')!.sizes) expect(Math.abs(s.offer!.month.total - s.month.total / 2)).toBeLessThanOrEqual(0.01)
  })

  it("gives a store its own version, never kept, and leaves India's book as it is", async () => {
    state.money.set('US:t1', moneyOf({ ...US, rate: 0.012 }))
    const a = await planPricesFor('US', { tenantId: 't1' })
    const b = await planPricesFor('US', { tenantId: 't1' })
    expect(a).not.toBe(b)
    expect(a.fx?.perInr).toBe(0.012)
    expect(state.calls).toContainEqual(['US', { tenantId: 't1' }])
    const india = await planPricesFor('IN', { tenantId: 't1', fresh: true })
    expect(india).toMatchObject({ currency: 'INR', fx: null })
    expect(state.calls.at(-1)).toEqual(['IN', { tenantId: null }])
  })
})
