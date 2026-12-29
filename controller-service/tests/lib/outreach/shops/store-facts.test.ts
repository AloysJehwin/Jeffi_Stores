// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), plans: vi.fn(), month: vi.fn(), share: 0.05 }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.query }) }))
vi.mock('@/lib/payments/razorpay-route', () => ({ commissionPct: () => h.share }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@controller/lib/billing/lines', () => ({ YEARLY_MULTIPLIER: 10 }))
vi.mock('@controller/lib/compute/catalog', () => ({ computePlans: h.plans, getCatalog: async () => ({}) }))
vi.mock('@controller/lib/compute/pricing', () => ({ planMonth: h.month }))

import { storeFacts, storeLines, type StoreFacts } from '@controller/lib/outreach/shops/store-facts'

const NOW = new Date('2027-01-05T06:00:00Z')
const coupon = (o: Record<string, unknown> = {}) => ({
  id: 'c', code: 'FIRST50', name: 'First 50', benefits: [{ kind: 'design', design: 'ai', percentOff: 100 }, { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }],
  status: 'active', starts_at: null, ends_at: null, max_claims: 50, use_within_days: null, audience: 'new', region: 'any', emails: null, offered: true,
  created_at: '2027-01-01T00:00:00Z', updated_at: '2027-01-01T00:00:00Z', claims: 7, ...o,
})

beforeEach(() => {
  h.share = 0.05
  h.query.mockReset().mockResolvedValue({ rows: [] })
  h.plans.mockReset().mockResolvedValue([{ slug: 'growth' }, { slug: 'basic' }])
  h.month.mockReset().mockImplementation((p: { slug: string }) => ({ total: p.slug === 'basic' ? 2637.6 : 5200 }))
})

describe('what a caller may say about a store', () => {
  it('takes the smallest plan with GST, our share and the running offer from the settings', async () => {
    h.query.mockResolvedValue({ rows: [coupon()] })
    expect(await storeFacts(NOW)).toEqual({ price: '₹2,638', share: 5, offer: { plan: { off: '50 percent', months: 3, plans: null }, freeDesign: true, left: 43 } })
    h.share = 0.025
    expect((await storeFacts(NOW)).share).toBe(2.5)
  })

  it('names an offer only while a new shop in India could take it', async () => {
    const none = async (o: Record<string, unknown>) => {
      h.query.mockResolvedValue({ rows: [coupon(o)] })
      return (await storeFacts(NOW)).offer
    }
    expect(await none({ claims: 50 })).toBeNull()
    expect(await none({ region: 'abroad' })).toBeNull()
    expect(await none({ ends_at: '2027-01-04T00:00:00Z' })).toBeNull()
    expect(await none({ starts_at: '2027-01-06T00:00:00Z' })).toBeNull()
    expect(await none({ emails: ['somebody@example.com'] })).toBeNull()
    expect(await none({ benefits: [{ kind: 'wallet_credit', amountInr: 500 }] })).toBeNull()
  })

  it('has no price rather than a wrong one', async () => {
    h.month.mockImplementation(() => {
      throw new Error('no server prices')
    })
    h.query.mockRejectedValue(new Error('database away'))
    expect(await storeFacts(NOW)).toEqual({ price: null, share: 5, offer: null })
  })
})

describe('the lines for the agent', () => {
  const facts: StoreFacts = { price: '₹2,638', share: 5, offer: null }
  const text = (f: Partial<StoreFacts> = {}, o?: { setupHours?: number | null }) => storeLines({ ...facts, ...f }, o).join('\n')

  it('tells the monthly price and our share together, and who carries none', () => {
    expect(text()).toContain('from ₹2,638 a month with GST')
    expect(text()).toMatch(/Our share: 5 percent of each sale .* cash-on-delivery order.*own carry no share/)
    expect(text()).toContain('hears the monthly price and this share in the same answer')
    expect(text({ price: null })).toContain('You have no figure now')
  })

  it('promises a discount or a date only when there is one', () => {
    expect(text()).toContain('no offer or discount now. Promise none.')
    expect(text()).toContain('Promise no other date.')
    const offer = { plan: { off: '₹500 a month', months: 2, plans: ['growth'] }, freeDesign: false, left: 3 }
    expect(text({ offer })).toContain('₹500 a month off the plan for the first 2 months (only with the plan growth)')
    expect(text({ offer })).not.toMatch(/design made by AI|\b3 left/)
    expect(text({}, { setupHours: 48 })).toContain('within 48 hours after that check')
  })

  it('never asks for money or papers, and never runs others down', () => {
    expect(text()).toContain('never ask for an OTP, a card, a bank account or a PAN')
    expect(text()).toContain('Never talk another company down.')
    expect(text()).not.toMatch(/[–—]/)
  })
})
