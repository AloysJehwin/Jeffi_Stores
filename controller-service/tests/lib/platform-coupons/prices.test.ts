import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Catalog, PriceRow } from '@/lib/compute/spec'

const fee = 2000
const prices = vi.hoisted(() => ({ rows: [] as PriceRow[] }))
const enterprise = { slug: 'enterprise', name: 'Enterprise', tier: 5, monthlyPriceInr: fee, active: true, defaultPreset: 'large', minPreset: 'large', minPlacement: 'dedicated', advanced: true, infraMargin: 0.2 }
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }), listPlans: async () => [{ slug: 'enterprise', name: 'Enterprise', tier: 5, monthly_price_inr: String(fee) }] }))
vi.mock('@/lib/billing/messaging-addon', () => ({ getMessagingAddonPricing: async () => ({ priceInr: 499 }) }))
vi.mock('@controller/lib/compute/catalog', () => ({
  computePlans: async () => [enterprise],
  getCatalog: async (): Promise<Catalog> => ({
    prices: prices.rows,
    settings: {
      usdInr: 88, margin: 0.25, gstRate: 0.18, platformShareUsd: 3, rootVolumeGb: 20, poolNodeType: 't4g.medium', poolCapacity: 4, sharedDbClass: 'db.t4g.small', sharedDbCapacity: 8,
      sharedDbStorageGb: 10, sharedDbMaxConnections: 200, minPrepayDays: 30, graceDays: 3, ebsGp3UsdGbMonth: 0.08, snapshotUsdGbMonth: 0.05,
    },
  }),
}))

import { couponPrices } from '@controller/lib/platform-coupons/admin'
import { mostOffInr } from '@controller/lib/platform-coupons/cost'

const row = (code: string, kind: PriceRow['kind'], usdHourly: number | null, usdGbMonth: number | null): PriceRow =>
  ({ code, kind, label: code, vcpu: 2, memoryMib: 8192, usdHourly, usdHourlyMultiAz: null, usdGbMonth, usdGbMonthMultiAz: null, sellable: true, sort: 0 })
const half = { kind: 'plan' as const, percentOff: 50, amountOffInr: null, months: 3, plans: null }

describe('the prices behind "What it can cost"', () => {
  beforeEach(() => {
    prices.rows = [row('ec2:t4g.large', 'ec2', 0.0672, null), row('ebs:gp3', 'ebs', null, 0.08)]
  })

  it('count a plan with its servers, as the plan step does', async () => {
    const p = await couponPrices()
    expect(p.plans).toEqual([{ slug: 'enterprise', name: 'Enterprise', monthlyInr: 9495.91, servers: true }])
    expect(mostOffInr(half, p)).toBe(14243.88)
  })

  it('say when the servers have no price', async () => {
    prices.rows = []
    expect((await couponPrices()).plans[0]).toMatchObject({ monthlyInr: fee, servers: false })
  })
})
