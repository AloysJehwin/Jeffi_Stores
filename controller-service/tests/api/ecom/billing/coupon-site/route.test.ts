import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ ownerApi: vi.fn(), picks: vi.fn(), use: vi.fn() }))
vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi: m.ownerApi }))
vi.mock('@controller/lib/billing/coupon-apply', () => ({ siteCouponPicks: m.picks, takeAddonCoupon: m.use }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))

import { POST } from '@controller/app/api/(ecom)/ecom/billing/coupon-site/route'

const site = '11111111-1111-4111-8111-111111111111'
const req = (body: unknown) => new NextRequest('http://localhost/api/ecom/billing/coupon-site?tenant=acme', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  m.ownerApi.mockResolvedValue({ tenant: { id: 't1', status: 'active' }, owner: { id: 'o1', email: 'o@example.com', name: null } })
  m.picks.mockResolvedValue([{ claimId: 'c1', index: 0, code: 'SITE2', kind: 'showcase_site', months: 2, sites: [{ id: site, name: 'Bakery' }] }])
  m.use.mockResolvedValue(true)
})

describe('POST /api/ecom/billing/coupon-site', () => {
  it('answers the owner check as it is', async () => {
    m.ownerApi.mockResolvedValue(NextResponse.json({ error: 'notSignedIn' }, { status: 401 }))
    expect((await POST(req({ claimId: 'c1', index: 0, siteId: site }))).status).toBe(401)
    expect(m.use).not.toHaveBeenCalled()
  })

  it('400 on a body that is not a pick', async () => {
    expect((await POST(req({ claimId: 'c1', index: 0, siteId: 'not-a-uuid' }))).status).toBe(400)
    expect(m.use).not.toHaveBeenCalled()
  })

  it('puts the coupon on a site it may go on', async () => {
    const res = await POST(req({ claimId: 'c1', index: 0, siteId: site }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(m.picks).toHaveBeenCalledWith('t1')
    expect(m.use).toHaveBeenCalledWith('t1', { kind: 'showcase_site', ref: site }, { claimId: 'c1', index: 0 })
  })

  it('409 for a site or coupon not on offer, and when it could not be used', async () => {
    expect((await POST(req({ claimId: 'c1', index: 0, siteId: '22222222-2222-4222-8222-222222222222' }))).status).toBe(409)
    expect((await POST(req({ claimId: 'c2', index: 0, siteId: site }))).status).toBe(409)
    expect(m.use).not.toHaveBeenCalled()
    m.use.mockResolvedValue(false)
    expect((await POST(req({ claimId: 'c1', index: 0, siteId: site }))).status).toBe(409)
    m.use.mockRejectedValue(new Error('db down'))
    expect((await POST(req({ claimId: 'c1', index: 0, siteId: site }))).status).toBe(409)
  })
})
