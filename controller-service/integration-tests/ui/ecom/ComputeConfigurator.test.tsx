import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { ComputeConfigurator, type ComputePlan } from '@controller/app/(ecom)/ecom/_compute/ComputeConfigurator'
import { PRESETS } from '@/lib/compute/presets'
import type { Catalog, PriceRow } from '@/lib/compute/spec'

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
const plans: ComputePlan[] = [{ slug: 'grow', name: 'Grow', monthlyPriceInr: 499, defaultPreset: 'small', minPreset: 'small', minPlacement: 'dedicated', advanced: true }]
const answer = { plan: { code: 'HALF' }, addons: [], prepaidUntil: null }

const quotes: any[] = []
beforeEach(() => {
  quotes.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ecom/compute/catalog') return new Response(JSON.stringify({ catalog, plans }))
    const body = JSON.parse(String(init?.body))
    quotes.push(body)
    return new Response(JSON.stringify({ capacityError: null, validation: { ok: true }, ...(body.coupon ? { coupon: answer } : {}) }))
  }))
})
afterEach(() => vi.unstubAllGlobals())

const spec = PRESETS.small.spec

describe('ComputeConfigurator and the owner’s coupons', () => {
  it('asks the server what the coupons do to the price and hands the answer on; a new version asks again', async () => {
    const onCoupon = vi.fn()
    const { rerender } = render(<ComputeConfigurator planSlug="grow" value={spec} onChange={() => {}} india coupon={{ interval: 'monthly', addons: ['ad_free'], onCoupon }} />)
    await waitFor(() => expect(onCoupon).toHaveBeenCalledWith(answer), { timeout: 3000 })
    expect(quotes.at(-1)).toMatchObject({ planSlug: 'grow', coupon: { interval: 'monthly', addons: ['ad_free'] } })
    expect(quotes.at(-1).coupon).not.toHaveProperty('tenantId')
    const asked = quotes.length
    rerender(<ComputeConfigurator planSlug="grow" value={spec} onChange={() => {}} india coupon={{ interval: 'monthly', addons: ['ad_free'], version: 1, onCoupon }} />)
    await waitFor(() => expect(quotes.length).toBe(asked + 1), { timeout: 3000 })
  })

  it('a running store asks for its own coupon', async () => {
    const onCoupon = vi.fn()
    render(<ComputeConfigurator planSlug="grow" value={spec} onChange={() => {}} india coupon={{ interval: 'yearly', tenantId: 't1', onCoupon }} />)
    await waitFor(() => expect(onCoupon).toHaveBeenCalledWith(answer), { timeout: 3000 })
    expect(quotes.at(-1).coupon).toEqual({ interval: 'yearly', tenantId: 't1' })
  })

  it('without coupons asks as before', async () => {
    render(<ComputeConfigurator planSlug="grow" value={spec} onChange={() => {}} india />)
    await waitFor(() => expect(quotes.length).toBeGreaterThan(0), { timeout: 3000 })
    expect(quotes[0]).not.toHaveProperty('coupon')
  })
})
