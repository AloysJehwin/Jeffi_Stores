import { describe, expect, it } from 'vitest'
import { presetSpec, withDedicatedDb } from '@/lib/compute/presets'
import type { Catalog, PriceRow } from '@/lib/compute/spec'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { monthlyTotal, quoteSpec } from '@controller/lib/compute/pricing'
import {
  addonAmount, bookAmount, bookMoney, bookPlan, chargedMonthInr, fromAmount, localAmount, planSizes, sizeSpec, splitTax, unitAmount,
  type PlanPriceBook,
} from '@controller/lib/region/plan-price-book'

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
const grow = { monthlyPriceInr: 499, infraMargin: 0.3 }
const GST = { name: 'GST', rate: 0.18, shown: true }
const NONE = { name: null, rate: 0, shown: false }

const month = (total: number) => splitTax(total, GST)
const book: PlanPriceBook = {
  country: 'IN', currency: 'INR', fx: null, tax: GST, yearlyMonths: 10, at: '2026-12-28T00:00:00.000Z', offer: null,
  plans: [{ slug: 'grow', name: 'Grow', tier: 2, defaultSize: 'small', sizes: [
    { size: 'small', month: month(1180), year: month(11800), dedicatedDb: { month: month(2360), year: month(23600) } },
    { size: 'medium', month: month(1770), year: month(17700) },
  ] }],
  addons: [{ id: 'ad_free', month: month(299) }],
  units: [{ id: 'sms', amount: 0.3 }, { id: 'site_design_ai', amount: 1000, list: 2000 }],
}

describe('the price book helpers', () => {
  it('split a price with GST in it into its part before tax and the tax; abroad all of it is the price', () => {
    expect(splitTax(1180, GST)).toEqual({ net: 1000, tax: 180, total: 1180 })
    expect(splitTax(1000, GST)).toEqual({ net: 847.46, tax: 152.54, total: 1000 })
    expect(splitTax(1000, NONE)).toEqual({ net: 1000, tax: 0, total: 1000 })
  })

  it('offer the sizes the plan choice offers, starting where it starts', () => {
    expect(planSizes({ minPreset: 'basic', defaultPreset: 'basic' })).toEqual({ sizes: ['basic'], start: 'basic' })
    expect(planSizes({ minPlacement: 'pool' })).toEqual({ sizes: ['shared'], start: 'shared' })
    const grow = planSizes({ minPreset: 'small', defaultPreset: 'small', minPlacement: 'dedicated' })
    expect(grow.sizes[0]).toBe('small')
    expect(grow.start).toBe('small')
    const big = planSizes({ minPreset: 'medium', defaultPreset: 'small' })
    expect(big.sizes).not.toContain('small')
    expect(big.start).toBe('medium')
    expect(planSizes({}).start).toBe('small')
  })

  it('give a size its servers, the database on its own when asked (the shared server has one)', () => {
    expect(sizeSpec('small')).toEqual(presetSpec('small'))
    expect(sizeSpec('small', true)).toEqual(withDedicatedDb(presetSpec('small'), 'small'))
    expect(sizeSpec('shared', true)).toEqual(presetSpec('shared'))
  })

  it('charge a month as the subscription stores it: the rounded monthly total; null without prices', () => {
    for (const k of ['small', 'medium'] as const) {
      const want = Math.round(monthlyTotal(quoteSpec(presetSpec(k), catalog, grow), 499, 0.18).total)
      expect(chargedMonthInr(presetSpec(k), grow, catalog)).toBe(want)
      expect(Number.isInteger(want)).toBe(true)
    }
    expect(chargedMonthInr(presetSpec('small'), grow, catalog, 0)).toBe(Math.round(monthlyTotal(quoteSpec(presetSpec('small'), catalog, grow), 0, 0.18).total))
    expect(chargedMonthInr(presetSpec('small'), grow, { ...catalog, prices: [] })).toBeNull()
  })

  it('read a plan, a size, an add-on and a unit from the book', () => {
    expect(bookPlan(book, 'grow')?.name).toBe('Grow')
    expect(bookPlan(book, 'pro')).toBeNull()
    expect(bookAmount(book, 'grow', 'small', 'monthly')?.total).toBe(1180)
    expect(bookAmount(book, 'grow', 'small', 'yearly')?.total).toBe(11800)
    expect(bookAmount(book, 'grow', 'small', 'monthly', { dedicatedDb: true })?.total).toBe(2360)
    expect(bookAmount(book, 'grow', 'medium', 'monthly', { dedicatedDb: true })).toBeNull()
    expect(bookAmount(book, 'grow', 'large', 'monthly')).toBeNull()
    expect(fromAmount(book.plans[0], 'monthly')?.total).toBe(1180)
    expect(fromAmount(book.plans[0], 'yearly')?.total).toBe(11800)
    expect(addonAmount(book, 'ad_free')?.total).toBe(299)
    expect(addonAmount(book, 'messaging')).toBeNull()
    expect(unitAmount(book, 'sms')).toBe(0.3)
    expect(unitAmount(book, 'email')).toBeNull()
  })

  it('keep rupees as they are and turn them into another currency at the book rate', () => {
    expect(localAmount({ currency: 'INR', fx: null }, 1180.5)).toBe(1180.5)
    expect(localAmount({ currency: 'EUR', fx: { perInr: 0.0107, asOf: '2026-12-28' } }, 1180)).toBe(12.63)
  })

  it('write rupee amounts as the plan choice writes them', () => {
    expect(bookMoney(book, 1180)).toBe(formatPlatformMoney(1180, { fractionDigits: 0 }))
    expect(bookMoney(book, 847.46)).toBe(formatPlatformMoney(847.46, { fractionDigits: 2 }))
  })
})
