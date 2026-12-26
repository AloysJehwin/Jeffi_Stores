import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  creds: vi.fn(),
  settings: vi.fn(),
  save: vi.fn(),
  prices: vi.fn(),
  limit: vi.fn(),
  question: vi.fn(),
  refund: vi.fn(),
  typed: vi.fn(),
  orderAction: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ withPlan: vi.fn(async (admin: unknown) => admin) }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: m.creds }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => ({ currency: 'INR' }) }))
vi.mock('@/lib/marketplace/ebay/kit', () => ({ ebayKitAdapter: () => ({ orderAction: m.orderAction }) }))
vi.mock('@/lib/marketplace/ebay/store', () => ({ setTypedPrice: m.typed }))
vi.mock('@/lib/marketplace/ebay/console', () => ({
  siteSettings: m.settings,
  saveSiteSettings: m.save,
  listingPrices: m.prices,
  sellingLimitView: m.limit,
  refundQuestion: m.question,
  sendRefund: m.refund,
  openReturns: async () => [{ returnId: '5000012345', orderNumber: 'ORD-1', status: 'initiated' }],
  cancellableOrders: async () => [],
}))

import { GET, POST } from '@admin/app/api/(admin)/admin/marketplaces/ebay/console/route'
import { requireAdminScope } from '@/lib/auth/jwt'

const URL = 'http://localhost/api/admin/marketplaces/ebay/console'
const post = (body: unknown) => new NextRequest(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('marketplaces/ebay/console', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    m.creds.mockResolvedValue({ mode: 'live', fields: { sites: 'EBAY_US,EBAY_DE' } })
  })

  it('reads the sites, prices, limit and the refund question under ebay:read', async () => {
    m.settings.mockResolvedValue([{ site: 'EBAY_US' }])
    expect(await (await GET(new NextRequest(`${URL}?view=settings`))).json()).toEqual({ storeCurrency: 'INR', sites: [{ site: 'EBAY_US' }] })
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toBe('ebay:read')
    m.prices.mockResolvedValue({ currency: 'USD', rows: [] })
    expect((await GET(new NextRequest(`${URL}?view=prices&site=EBAY_US`))).status).toBe(200)
    expect((await GET(new NextRequest(`${URL}?view=prices&site=EBAY_XX`))).status).toBe(400)
    m.limit.mockResolvedValue({ limit: null, used: null, left: null })
    expect(await (await GET(new NextRequest(`${URL}?view=limit`))).json()).toEqual({ limit: null, used: null, left: null })
    m.question.mockResolvedValue({ ret: {}, quote: { currency: 'USD', amount: 20, withheld: 0 }, store: { amount: 1680, currency: 'INR' } })
    expect(await (await GET(new NextRequest(`${URL}?view=refund&returnId=5000012345`))).json()).toEqual({ quote: { currency: 'USD', amount: 20, withheld: 0 }, store: { amount: 1680, currency: 'INR' } })
    expect((await GET(new NextRequest(`${URL}?view=refund&returnId=bad id`))).status).toBe(400)
    expect((await (await GET(new NextRequest(`${URL}?view=returns`))).json()).rows).toHaveLength(1)
    expect(await (await GET(new NextRequest(`${URL}?view=orders`))).json()).toEqual({ rows: [] })
    m.creds.mockResolvedValue(null)
    expect((await GET(new NextRequest(`${URL}?view=limit`))).status).toBe(409)
  })

  it('changes rules, typed prices, refunds and cancels only under ebay:write, with words for every refusal', async () => {
    expect((await POST(post({ action: 'site', site: 'EBAY_US', percent: 10, ending: '.99', typedRate: null }))).status).toBe(200)
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toBe('ebay:write')
    m.save.mockRejectedValueOnce(new Error('Choose how prices end.'))
    const bad = await POST(post({ action: 'site', site: 'EBAY_US', percent: 10, ending: 'x' }))
    expect([bad.status, (await bad.json()).error]).toEqual([400, 'Choose how prices end.'])
    m.typed.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect((await POST(post({ action: 'price', site: 'EBAY_US', ourSku: 'TS-L', price: 19.99 }))).status).toBe(200)
    expect((await POST(post({ action: 'price', site: 'EBAY_US', ourSku: 'TS-X', price: null }))).status).toBe(404)
    m.refund.mockRejectedValueOnce(new Error('The refund is now 18.00 USD, not what was confirmed. Ask again.'))
    const stale = await POST(post({ action: 'refund', returnId: '5000012345', confirmedAmount: 20 }))
    expect((await stale.json()).error).toMatch(/not what was confirmed/)
    m.orderAction.mockResolvedValue({ ok: true, status: 'cancelled' })
    expect((await POST(post({ action: 'cancel', externalOrderId: '12-34567-89012', reason: 'OUT_OF_STOCK' }))).status).toBe(200)
    expect(m.orderAction).toHaveBeenCalledWith({ externalOrderId: '12-34567-89012', action: 'cancel', reason: 'OUT_OF_STOCK' })
    expect((await POST(post({ action: 'cancel', externalOrderId: '12-34567-89012', reason: 'BORED' }))).status).toBe(400)
  })

  it('refunds and cancels only with the right to act on orders', async () => {
    vi.mocked(requireAdminScope).mockImplementation(async (_r, scope) => (scope === 'ebay_orders:write' ? NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) : { adminId: 'a1' }) as any)
    expect((await POST(post({ action: 'refund', returnId: '5000012345', confirmedAmount: 20 }))).status).toBe(403)
    expect((await POST(post({ action: 'cancel', externalOrderId: '12-1', reason: 'OUT_OF_STOCK' }))).status).toBe(403)
    expect(m.refund).not.toHaveBeenCalled()
    expect(m.orderAction).not.toHaveBeenCalled()
    expect((await POST(post({ action: 'site', site: 'EBAY_US', percent: 10, ending: '.99' }))).status).toBe(200)
  })
})
