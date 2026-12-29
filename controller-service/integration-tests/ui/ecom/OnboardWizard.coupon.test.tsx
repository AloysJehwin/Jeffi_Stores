import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import type { Catalog, PriceRow } from '@/lib/compute/spec'
import type { ComputePlan } from '@controller/app/(ecom)/ecom/_compute/ComputeConfigurator'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackStoreApplication: vi.fn() }))

import OnboardWizard from '@controller/app/(ecom)/ecom/onboard/OnboardWizard'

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
const answer = {
  plan: { code: 'HALF', offPaise: 50000, months: 1, firstPaise: 50000, thenPaise: 100000, interval: 'monthly', cyclePaise: 100000, backPaise: 0 },
  addons: [{ id: 'ad_free', code: 'ADS', months: 2 }],
  prepaidUntil: null,
}

const quotes: any[] = []
beforeEach(() => {
  quotes.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ecom/compute/catalog') return new Response(JSON.stringify({ catalog, plans }))
    if (url === '/api/ecom/compute/quote') {
      const body = JSON.parse(String(init?.body))
      quotes.push(body)
      return new Response(JSON.stringify({ capacityError: null, validation: { ok: true }, ...(body.coupon ? { coupon: answer } : {}) }))
    }
    if (url === '/api/ecom/coupons') return new Response(JSON.stringify({ coupons: [], offer: null }))
    return new Response('{}')
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('OnboardWizard plan step with the owner\u2019s coupons', () => {
  it('shows the first months and the price after them, the free add-on and the coupon field, in the server\u2019s numbers', async () => {
    render(
      <ToastProvider>
        <ConfirmProvider>
          <OnboardWizard
            owner={{ email: 'owner@example.com', name: null }}
            plans={[{ slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499' }]}
            addons={[{ id: 'ad_free', priceInr: 299 }]}
            computeEnabled
            yearlyMonths={10}
            initialDraft={{ current_step: 0, data: { planSlug: 'grow', interval: 'monthly', addons: ['ad_free'] } }}
          />
        </ConfirmProvider>
      </ToastProvider>
    )
    expect(await screen.findByText('Coupon HALF: \u20b9500 for your first month, then \u20b91,000 a month', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getAllByText('Free for 2 months with coupon ADS').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Coupon code')).toBeInTheDocument()
    expect(quotes.at(-1)).toMatchObject({ planSlug: 'grow', coupon: { interval: 'monthly', addons: ['ad_free'] } })
  })
})
