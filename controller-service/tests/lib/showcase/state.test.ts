import { beforeEach, describe, expect, it, vi } from 'vitest'

// What the console shows a site costs: its own price, what its subscription charges a month, and the hosting line.

const h = vi.hoisted(() => ({ prices: vi.fn(), line: vi.fn(), sub: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }), getOwnerById: vi.fn(), getOwnerTenants: vi.fn(), hasService: vi.fn() }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'example.test' }))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendShowcaseEmail: vi.fn() }))
vi.mock('@/lib/email/recipient', () => ({ mailFor: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ countUnreadShowcaseLeads: async () => 0, listShowcasesByOwner: vi.fn(), getShowcaseById: vi.fn(), resumeShowcase: vi.fn(), tenantIsUnbilled: vi.fn() }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: vi.fn(), businessWorkspace: vi.fn() }))
vi.mock('@/lib/showcase/host', () => ({ showcaseHost: (slug: string) => `${slug}.example.test`, showcaseUrl: (slug: string) => `https://${slug}.example.test`, showcasePreviewUrl: (slug: string) => `https://${slug}.example.test/?own` }))
vi.mock('@controller/lib/billing/lines', () => ({ YEARLY_MULTIPLIER: 10, getOpenLine: h.line }))
vi.mock('@controller/lib/billing/subscription', () => ({
  applyChange: vi.fn(),
  couponView: () => null,
  currentSubscription: h.sub,
  getBillingSubscription: vi.fn(async () => null),
  isPaying: (s: { status: string } | null) => !!s && ['authenticated', 'active', 'pending'].includes(s.status),
}))
vi.mock('@controller/lib/region/showcase-prices', () => ({ showcasePrices: h.prices }))
vi.mock('@controller/lib/region/plan-prices', () => ({ planPricesFor: vi.fn() }))
vi.mock('@controller/lib/region/plan-price-book', () => ({ fromAmount: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))

import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { hostingView } from '@controller/lib/showcase/hosting'
import { showcaseConsoleState } from '@controller/lib/showcase/state'

const trialEndsAt = new Date(Date.now() + 3 * 86_400_000).toISOString()
const site = { id: 's1', tenantId: 't1', ownerId: 'o1', slug: 'acme', status: 'live', business: { name: 'Acme' }, page: {}, paidUntil: null, trialEndsAt, renew: true, publishedAt: '2026-12-20T00:00:00Z', pauseReason: null, lastChargeError: null } as unknown as ShowcaseSiteRow
const line = { status: 'trial', subscriptionId: 'sub-1', trialEndsAt, endsAt: null, graceUntil: null, coupon: null }
/** Its subscription, the languages on it too; amounts in the smallest unit. */
const bill = (currency: string, inrRate: number, lines: number[], o: object = {}) => ({ id: 'sub-1', status: 'authenticated', interval: 'monthly', amountPaise: lines.reduce((a, b) => a + b, 0), currency, inrRate, lines: lines.map(amountPaise => ({ amountPaise })), graceUntil: null, checkoutUrl: null, ...o })
const book = (currency: string, hosting: [number, string], languages: [number, string]) => {
  const item = ([amount, text]: [number, string]) => ({ money: { amount, currency }, text })
  return { showcase_site: item(hosting), showcase_multilingual: item(languages), showcase_redesign: item([1, 'x']), showcase_picture: item([1, 'x']), studio_change: item([1, 'x']) }
}
const INDIA = book('INR', [200, '₹200'], [99, '₹99'])
const ABROAD = book('USD', [3, '$3'], [1.5, '$1.50'])
const rupees = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })

beforeEach(() => {
  h.prices.mockReset().mockResolvedValue(INDIA)
  h.line.mockReset().mockResolvedValue(line)
  h.sub.mockReset().mockResolvedValue(bill('INR', 1, [20000, 9900]))
})

describe('showcaseConsoleState', () => {
  it('shows India’s ₹200 and what the subscription charges with the languages on it', async () => {
    const s = await showcaseConsoleState(site)
    expect(h.prices).toHaveBeenCalledWith({ tenantId: 't1' }, 'en')
    expect(s).toMatchObject({ priceInr: 200, price: rupees(200), monthlyInr: 299, monthly: rupees(299), autopay: true })
    expect(hostingView(s)).toMatchObject({ kind: 'trial_autopay', detail: 'Autopay set · ₹200/month after' })

    h.line.mockResolvedValue(null)
    h.sub.mockResolvedValue(null)
    expect(await showcaseConsoleState(site)).toMatchObject({ priceInr: 200, monthlyInr: 200, monthly: rupees(200) })
  })

  it('shows a country’s own price and its bill in that currency, with rupees only where rupees are named', async () => {
    h.prices.mockResolvedValue(ABROAD)
    h.sub.mockResolvedValue(bill('USD', 80, [300, 150]))
    const s = await showcaseConsoleState(site)
    expect(s).toMatchObject({ priceInr: 200, price: { amount: 3, currency: 'USD', text: '$3' }, monthlyInr: 360, monthly: { amount: 4.5, currency: 'USD', text: '$4.50' } })
    expect(hostingView(s)).toMatchObject({ kind: 'trial_autopay', detail: 'Autopay set · $3/month after' })

    // A yearly bill without its lines: ten months are paid for twelve.
    h.sub.mockResolvedValue(bill('USD', 80, [], { interval: 'yearly', amountPaise: 3000 }))
    expect(await showcaseConsoleState(site)).toMatchObject({ monthlyInr: 240, monthly: { amount: 3, currency: 'USD', text: '$3' } })
  })

  it('shows rupees while billing abroad is off, and India’s list when the prices can’t be read', async () => {
    const want = { priceInr: 200, price: rupees(200), monthlyInr: 200, monthly: rupees(200) }
    h.sub.mockResolvedValue(bill('INR', 1, [20000]))
    expect(await showcaseConsoleState({ ...site, country: 'US' })).toMatchObject(want)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.prices.mockRejectedValue(new Error('db'))
    const s = await showcaseConsoleState(site)
    expect(s).toMatchObject(want)
    expect(hostingView(s).detail).toBe('Autopay set · ₹200/month after')
  })
})
