// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), plans: vi.fn(), month: vi.fn(), book: vi.fn(), share: 0.05 }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.query }) }))
vi.mock('@/lib/payments/razorpay-route', () => ({ commissionPct: () => h.share }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: vi.fn() }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@controller/lib/billing/lines', () => ({ YEARLY_MULTIPLIER: 10 }))
vi.mock('@controller/lib/compute/catalog', () => ({ computePlans: h.plans, getCatalog: async () => ({}) }))
vi.mock('@controller/lib/compute/pricing', () => ({ planMonth: h.month }))
vi.mock('@controller/lib/region/plan-prices', () => ({ planPricesFor: h.book }))

import { storeFacts, storeLines, type StoreFacts } from '@controller/lib/outreach/shops/store-facts'

const NOW = new Date('2027-01-05T06:00:00Z')
const coupon = (o: Record<string, unknown> = {}) => ({
  id: 'c', code: 'FIRST50', name: 'First 50', benefits: [{ kind: 'design', design: 'ai', percentOff: 100 }, { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }],
  status: 'active', starts_at: null, ends_at: null, max_claims: 50, use_within_days: null, audience: 'new', region: 'any', emails: null, offered: true,
  created_at: '2027-01-01T00:00:00Z', updated_at: '2027-01-01T00:00:00Z', claims: 7, ...o,
})
const amount = (total: number) => ({ net: total, tax: 0, total })
/** A country's price list: its two plans' smallest sizes and the Showcase month. */
const bookOf = (currency: string, months: [growth: number, basic: number], site: number) => ({
  currency, fx: null, units: [], addons: [{ id: 'showcase_site', month: amount(site) }],
  plans: months.map((m, i) => ({ slug: i ? 'basic' : 'growth', sizes: [{ month: amount(m), year: amount(m * 10) }] })),
})

beforeEach(() => {
  h.share = 0.05
  h.query.mockReset().mockResolvedValue({ rows: [] })
  h.plans.mockReset().mockResolvedValue([{ slug: 'growth' }, { slug: 'basic' }])
  h.month.mockReset().mockImplementation((p: { slug: string }) => ({ total: p.slug === 'basic' ? 2637.6 : 5200 }))
  h.book.mockReset().mockRejectedValue(new Error('price list away'))
})

describe('what a caller may say about a store', () => {
  it('takes the smallest plan with GST, our share and the running offer from the settings', async () => {
    h.query.mockResolvedValue({ rows: [coupon()] })
    const india = { price: '₹2,638', gst: true, showcase: '₹200', share: 5, offer: { plan: { off: '50 percent', months: 3, plans: null }, freeDesign: true, left: 43 } }
    expect(await storeFacts(NOW)).toEqual(india)
    expect(await storeFacts(NOW, 'in')).toEqual(india)
    expect(h.book).not.toHaveBeenCalled()
    h.share = 0.025
    expect((await storeFacts(NOW)).share).toBe(2.5)
  })

  it("takes a shop abroad's figures from its country's prices, without GST and without an offer that does not hold there", async () => {
    h.query.mockResolvedValue({ rows: [coupon()] })
    h.book.mockResolvedValue(bookOf('USD', [79, 39], 3))
    const us = await storeFacts(NOW, 'us')
    expect(us).toEqual({ price: '$39', gst: false, showcase: '$3', share: 5, offer: null })
    expect(new Set(h.book.mock.calls.map(c => c[0]))).toEqual(new Set(['US']))
    const said = storeLines(us).join('\n')
    expect(said).toContain('from $39 a month, the server included;')
    expect(said).toContain('then costs $3 a month and needs no papers.')
    expect(said).not.toContain('₹')
  })

  it('stays in rupees abroad while billing there is off, with an offer only if a shop there could take it', async () => {
    h.book.mockResolvedValue(bookOf('INR', [5600, 2799], 200))
    h.query.mockResolvedValue({ rows: [coupon({ region: 'india' })] })
    expect(await storeFacts(NOW, 'DE')).toEqual({ price: '₹2,799', gst: false, showcase: '₹200', share: 5, offer: null })
    h.query.mockResolvedValue({ rows: [coupon({ region: 'abroad' })] })
    expect((await storeFacts(NOW, 'DE')).offer).toMatchObject({ left: 43 })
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
    expect(await storeFacts(NOW)).toEqual({ price: null, gst: true, showcase: '₹200', share: 5, offer: null })
    const abroad = await storeFacts(NOW, 'US')
    expect(abroad).toEqual({ price: null, gst: false, showcase: null, share: 5, offer: null })
    expect(storeLines(abroad).join('\n')).toContain('then costs a monthly price our team tells them and needs no papers.')
  })
})

describe('the lines for the agent', () => {
  const facts: StoreFacts = { price: '₹2,638', gst: true, showcase: '₹200', share: 5, offer: null }
  const text = (f: Partial<StoreFacts> = {}, o?: { setupHours?: number | null }) => storeLines({ ...facts, ...f }, o).join('\n')

  it('tells the monthly price and our share together, and who carries none', () => {
    expect(text()).toContain('from ₹2,638 a month with GST')
    expect(text()).toMatch(/Our share: 5 percent of each sale .* cash-on-delivery order.*own carry no share/)
    expect(text()).toContain('hears the monthly price and this share in the same answer')
    expect(text({ price: null })).toContain('You have no figure now')
    expect(text()).toContain('is made for free, stays free for 7 days once it is live, then costs ₹200 a month and needs no papers. Our team can make one.')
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
