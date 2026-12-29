import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog, PriceRow } from '@/lib/compute/spec'

const state = vi.hoisted(() => ({ coupons: [] as Record<string, unknown>[], addonsDown: false, asked: 0 }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: state.coupons }) }) }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: async () => undefined }))
vi.mock('@/lib/billing/requested-addons', () => ({
  addonPrices: async () => {
    if (state.addonsDown) throw new Error('down')
    return [{ id: 'messaging', priceInr: 499 }, { id: 'ad_free', priceInr: 299 }]
  },
}))
vi.mock('@controller/lib/compute/catalog', () => ({
  getCatalog: async () => {
    state.asked++
    return catalog
  },
  computePlans: async () => plans,
  planCompute: async (slug: string) => plans.find(p => p.slug === slug) ?? null,
}))

import { abroadPriceInr, documentPriceInr, messagePriceInr } from '@jeffi/pricing'
import { SHOWCASE_MULTILINGUAL_PRICE_INR, SHOWCASE_PICTURE_PRICE_INR, SHOWCASE_PRICE_INR, SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'
import { priceInrMonthForPlan } from '@controller/lib/compute/pricing-month'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { CORRECTIONS_FREE_PER_WEEK, CORRECTION_PRICE_INR, DESIGN_PRICES } from '@controller/lib/site-studio/allowance'
import { planOffPaise } from '@controller/lib/platform-coupons/terms'
import { planPricesFor, publicOffer } from '@controller/lib/region/plan-prices'
import { addonAmount, planSizes, sizeSpec, unitAmount, type PlanPriceBook } from '@controller/lib/region/plan-price-book'

// The seeded prices and default settings, as tests/lib/compute/pricing.test.ts has them.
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
// Given out of tier order: the book sorts them.
const plans = [
  { slug: 'scale', name: 'Scale', tier: 3, monthlyPriceInr: 1999, active: true, defaultPreset: 'large', minPreset: 'medium', minPlacement: 'dedicated', advanced: true, rdsMargin: 0.3 },
  { slug: 'grow', name: 'Grow', tier: 2, monthlyPriceInr: 499, active: true, defaultPreset: 'small', minPreset: 'small', minPlacement: 'dedicated', advanced: true, infraMargin: 0.2 },
  { slug: 'starter', name: 'Starter', tier: 1, monthlyPriceInr: 199, active: true, defaultPreset: null, minPreset: null, minPlacement: 'pool', advanced: false },
]
const NOW = new Date('2026-12-28T10:00:00.000Z')
const coupon = (code: string, over: Record<string, unknown> = {}) => ({
  id: code, code, name: code, note: null, status: 'active', starts_at: null, ends_at: null, max_claims: null, use_within_days: null,
  audience: 'new', region: 'any', emails: null, offered: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', claims: 0,
  benefits: [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }],
  ...over,
})

beforeEach(() => {
  state.coupons = []
  state.addonsDown = false
})

// Each plan's sizes as the subscription is charged for them (tenant_compute.price_inr_month).
async function expectCharged(book: PlanPriceBook) {
  let compared = 0
  for (const p of [...plans].sort((a, b) => a.tier - b.tier)) {
    const priced: string[] = []
    for (const size of planSizes(p as Parameters<typeof planSizes>[0]).sizes) {
      const charged = await priceInrMonthForPlan(p.slug, sizeSpec(size))
      const got = book.plans.find(b => b.slug === p.slug)?.sizes.find(s => s.size === size)
      if (charged == null) {
        expect(got).toBeUndefined()
        continue
      }
      priced.push(size)
      expect(got!.month.total).toBe(charged)
      expect(got!.year.total).toBe(charged * YEARLY_MULTIPLIER)
      const db = size === 'shared' ? null : await priceInrMonthForPlan(p.slug, sizeSpec(size, true))
      expect(got!.dedicatedDb?.month.total ?? null).toBe(db)
      compared++
    }
    expect(book.plans.find(b => b.slug === p.slug)?.sizes.map(s => s.size) ?? []).toEqual(priced)
  }
  expect(compared).toBeGreaterThan(3)
}

describe('planPricesFor', () => {
  it('India: every plan and size at what the subscription charges, GST split out of the price', async () => {
    const book = await planPricesFor('IN', { now: NOW })
    await expectCharged(book)
    expect(book).toMatchObject({ country: 'IN', currency: 'INR', fx: null, tax: { name: 'GST', rate: 0.18, shown: true }, yearlyMonths: YEARLY_MULTIPLIER })
    expect(book.plans.map(p => p.slug)).toEqual(['starter', 'grow', 'scale'].filter(s => book.plans.some(p => p.slug === s)))
    const small = book.plans.find(p => p.slug === 'grow')!.sizes[0]
    expect(small.month.net + small.month.tax).toBeCloseTo(small.month.total, 2)
    expect(small.month.tax).toBeGreaterThan(0)
    expect(book.plans.find(p => p.slug === 'scale')?.defaultSize).toBe('large')
  })

  it('abroad: the same totals, no tax line', async () => {
    const [india, abroad] = await Promise.all([planPricesFor('IN', { now: NOW }), planPricesFor('de', { now: NOW })])
    await expectCharged(abroad)
    expect(abroad).toMatchObject({ country: 'DE', currency: 'INR', tax: { name: null, rate: 0, shown: false } })
    for (const p of abroad.plans) {
      for (const s of p.sizes) {
        expect(s.month).toEqual({ net: s.month.total, tax: 0, total: s.month.total })
        expect(s.month.total).toBe(india.plans.find(i => i.slug === p.slug)!.sizes.find(x => x.size === s.size)!.month.total)
      }
    }
  })

  it('lists the add-ons, and keeps the plans when the add-on prices are down', async () => {
    const book = await planPricesFor('IN', { now: NOW })
    expect(book.addons.map(a => a.id)).toEqual(['messaging', 'ad_free', 'showcase_site', 'showcase_multilingual'])
    expect(addonAmount(book, 'ad_free')?.total).toBe(299)
    expect(addonAmount(book, 'showcase_site')?.total).toBe(SHOWCASE_PRICE_INR)
    expect(addonAmount(book, 'showcase_multilingual')?.total).toBe(SHOWCASE_MULTILINGUAL_PRICE_INR)
    state.addonsDown = true
    const without = await planPricesFor('IN', { now: NOW })
    expect(without.plans.length).toBe(book.plans.length)
    expect(without.addons.map(a => a.id)).toEqual(['showcase_site', 'showcase_multilingual'])
  })

  it('prices messages, documents and AI jobs as they are charged, messages abroad at that country’s rate', async () => {
    const [india, abroad] = await Promise.all([planPricesFor('IN', { now: NOW }), planPricesFor('DE', { now: NOW })])
    expect(unitAmount(india, 'sms')).toBe(messagePriceInr('sms'))
    expect(unitAmount(india, 'whatsapp')).toBe(messagePriceInr('whatsapp'))
    expect(unitAmount(abroad, 'sms')).toBe(abroadPriceInr('sms', 'DE'))
    expect(unitAmount(abroad, 'email')).toBe(messagePriceInr('email'))
    expect(unitAmount(india, 'invoice')).toBe(documentPriceInr('invoice') || null)
    expect(india.units.find(u => u.id === 'site_design_ai')).toEqual({ id: 'site_design_ai', amount: DESIGN_PRICES.ai.priceInr, list: DESIGN_PRICES.ai.listInr })
    expect(india.units.find(u => u.id === 'studio_change')).toEqual({ id: 'studio_change', amount: CORRECTION_PRICE_INR, freePerWeek: CORRECTIONS_FREE_PER_WEEK })
    expect(unitAmount(india, 'showcase_redesign')).toBe(SHOWCASE_REDESIGN_PRICE_INR)
    expect(unitAmount(india, 'showcase_picture')).toBe(SHOWCASE_PICTURE_PRICE_INR)
    expect(india.units.every(u => u.amount > 0)).toBe(true)
  })

  it('carries the newest offered coupon anyone new in the country may take, and its first months on each size', async () => {
    state.coupons = [
      coupon('ADDS', { benefits: [{ kind: 'addon', addon: 'ad_free', months: 2 }] }),
      coupon('LIST', { emails: ['someone@example.com'] }),
      coupon('INDIA', { region: 'india' }),
      coupon('WORLD', { region: 'any', max_claims: 10, claims: 4, ends_at: '2027-01-31T00:00:00Z', benefits: [{ kind: 'plan', percentOff: null, amountOffInr: 200, months: 2, plans: ['grow'] }] }),
    ]
    const india = await planPricesFor('IN', { now: NOW })
    expect(india.offer).toEqual({ code: 'INDIA', percentOff: 50, amountOff: null, months: 3, plans: null, endsAt: null, left: null })
    const small = india.plans.find(p => p.slug === 'grow')!.sizes[0]
    const off = planOffPaise({ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }, { slug: 'grow', monthlyPaise: small.month.total * 100 }) / 100
    expect(small.offer).toMatchObject({ months: 3, month: { total: Math.round((small.month.total - off) * 100) / 100 } })

    const abroad = await planPricesFor('DE', { now: NOW })
    expect(abroad.offer).toMatchObject({ code: 'WORLD', amountOff: 200, months: 2, plans: ['grow'], left: 6, endsAt: '2027-01-31T00:00:00.000Z' })
    const grow = abroad.plans.find(p => p.slug === 'grow')!.sizes[0]
    expect(grow.offer?.month.total).toBe(grow.month.total - 200)
    expect(abroad.plans.find(p => p.slug === 'scale')?.sizes.every(s => !s.offer)).toBe(true)
  })

  it('offers nothing when no coupon may be taken', async () => {
    state.coupons = [coupon('FULL', { max_claims: 5, claims: 5 }), coupon('LATER', { starts_at: '2027-01-05T00:00:00Z' })]
    expect(await publicOffer('IN', NOW)).toBeNull()
    expect((await planPricesFor('IN', { now: NOW })).offer).toBeNull()
  })

  it('keeps a country’s book a minute, unless asked fresh', async () => {
    const a = await planPricesFor('GB', { fresh: true })
    const asked = state.asked
    const b = await planPricesFor('gb')
    expect(b).toBe(a)
    expect(state.asked).toBe(asked)
    const c = await planPricesFor('GB', { fresh: true })
    expect(c).not.toBe(a)
    expect(state.asked).toBe(asked + 1)
  })
})
