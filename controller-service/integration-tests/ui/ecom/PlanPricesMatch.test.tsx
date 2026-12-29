import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Catalog, PresetKey, PriceRow } from '@/lib/compute/spec'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/pricing' }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackStoreApplication: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: async () => undefined }))
vi.mock('@/lib/billing/requested-addons', () => ({ addonPrices: async () => [] }))
vi.mock('@controller/lib/compute/catalog', () => ({
  getCatalog: async () => catalog,
  computePlans: async () => [{ ...grow, tier: 2, active: true }],
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { PRESETS } from '@/lib/compute/presets'
import { listPrice } from '@controller/lib/region/list-price'
import { ComputeConfigurator, type ComputePlan } from '@controller/app/(ecom)/ecom/_compute/ComputeConfigurator'
import PricingCards from '@controller/app/(ecom)/ecom/pricing/PricingCards'
import OnboardWizard from '@controller/app/(ecom)/ecom/onboard/OnboardWizard'
import { planPricesFor } from '@controller/lib/region/plan-prices'
import { bookMoney, bookPlan, fromAmount, planSizes, type PlanPriceBook } from '@controller/lib/region/plan-price-book'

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
const grow: ComputePlan = { slug: 'grow', name: 'Grow', monthlyPriceInr: 499, defaultPreset: 'small', minPreset: 'small', minPlacement: 'dedicated', advanced: true, infraMargin: 0.2 } as ComputePlan
const NOW = new Date('2026-12-28T10:00:00.000Z')

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/ecom/compute/catalog') return new Response(JSON.stringify({ catalog, plans: [grow] }))
    if (url === '/api/ecom/compute/quote') return new Response(JSON.stringify({ capacityError: null, validation: { ok: true } }))
    if (url === '/api/ecom/coupons') return new Response(JSON.stringify({ coupons: [], offer: null }))
    return new Response('{}')
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The pricing page's cell for a size of Grow: its month, and with the database on its own. */
function pricingCell(size: PresetKey): string | null {
  render(<PricingCards book={book} />)
  const cell = document.querySelector(`[data-size-price="grow:${size}"]`)?.textContent ?? null
  cleanup()
  return cell
}
let book: PlanPriceBook

async function choiceCards(india: boolean) {
  render(<ComputeConfigurator planSlug="grow" value={PRESETS.small.spec} onChange={() => {}} india={india} />)
  const group = await screen.findByRole('radiogroup', { name: 'Server size' }, { timeout: 4000 })
  return within(group).getAllByRole('radio')
}

for (const [country, india] of [['IN', true], ['DE', false]] as const) {
  describe(`the pricing page and the plan choice, ${country}`, () => {
    beforeEach(async () => {
      book = await planPricesFor(country, { now: NOW })
    })

    it('give every size of a plan the same month, with the database on the server and on its own', async () => {
      const plan = bookPlan(book, 'grow')!
      const cells = Object.fromEntries(planSizes(grow).sizes.map(k => [k, pricingCell(k)]))
      const cards = await choiceCards(india)
      const sizes = planSizes(grow).sizes
      expect(cards).toHaveLength(sizes.length)
      let compared = 0
      sizes.forEach((k, i) => {
        const priced = plan.sizes.find(s => s.size === k)
        if (!priced) return expect(cells[k]).toBeNull()
        for (const amount of [priced.month.total, priced.dedicatedDb?.month.total].filter((n): n is number => n != null)) {
          const money = bookMoney(book, amount)
          expect(cells[k]).toContain(money)
          expect(cards[i].textContent).toContain(money)
          compared++
        }
      })
      expect(compared).toBeGreaterThan(2)
    })

    it('start from the same price, and total the chosen size the same', async () => {
      const plan = bookPlan(book, 'grow')!
      render(<PricingCards book={book} />)
      const from = bookMoney(book, fromAmount(plan, 'monthly')!.total)
      const list = bookMoney(book, listPrice(fromAmount(plan, 'monthly')!.total)!)
      expect(document.querySelector('[data-plan-price="grow"]')?.textContent).toContain(from)
      expect(document.querySelector('[data-plan-price="grow"] [data-list-price]')?.textContent).toContain(list)
      cleanup()
      await choiceCards(india)
      expect(screen.getByRole('radiogroup', { name: 'Plan' }).textContent).toContain(from)
      expect(screen.getByRole('radiogroup', { name: 'Plan' }).textContent).toContain(list)
      const small = plan.sizes.find(s => s.size === 'small')!
      expect(screen.getByText('Total per month').parentElement?.textContent).toContain(bookMoney(book, small.month.total))
    })
  })
}

describe('a year paid at once', () => {
  it('costs the same on the pricing page and at sign-up', async () => {
    book = await planPricesFor('IN', { now: NOW })
    const year = bookMoney(book, fromAmount(bookPlan(book, 'grow')!, 'yearly')!.total)
    render(<PricingCards book={book} />)
    fireEvent.click(screen.getByRole('tab', { name: /Yearly/ }))
    await waitFor(() => expect(document.querySelector('[data-plan-price="grow"]')?.textContent).toContain(year))
    cleanup()
    render(
      <ToastProvider>
        <ConfirmProvider>
          <OnboardWizard
            owner={{ email: 'owner@example.com', name: null }}
            plans={[{ slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499' }]}
            computeEnabled
            yearlyMonths={book.yearlyMonths}
            initialDraft={{ current_step: 0, data: { planSlug: 'grow', interval: 'yearly' } }}
          />
        </ConfirmProvider>
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText(/Billed yearly/).textContent).toContain(year), { timeout: 4000 })
  })
})
