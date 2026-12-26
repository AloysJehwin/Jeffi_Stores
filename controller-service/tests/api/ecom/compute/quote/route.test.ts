import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { z } from 'zod'

const m = vi.hoisted(() => ({ owner: vi.fn(), plan: vi.fn(), quote: vi.fn(), tenants: vi.fn(), signup: vi.fn(), running: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: m.owner }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@controller/lib/compute/catalog', () => ({ getCatalog: async () => ({}), planCompute: m.plan }))
vi.mock('@controller/lib/compute/schema', () => ({ ComputeSpecSchema: z.object({ cpu: z.number() }).passthrough() }))
vi.mock('@controller/lib/compute/quote', () => ({ quoteForPlan: m.quote }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
vi.mock('@/lib/tenant-registry', () => ({ getOwnerTenants: m.tenants }))
vi.mock('@controller/lib/billing/coupon-preview', () => ({ signupCoupon: m.signup, runningPlanCoupon: m.running }))

import { POST } from '@controller/app/api/(ecom)/ecom/compute/quote/route'

const quote = { preset: 'small', validation: { ok: true }, quote: {}, total: { total: 2235 }, capacityError: null }
const coupon = { plan: { code: 'HALF' }, addons: [], prepaidUntil: null }
const tenantId = '11111111-1111-4111-8111-111111111111'
const req = (body: unknown) => new NextRequest('http://localhost/api/ecom/compute/quote', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  m.owner.mockResolvedValue({ id: 'o1' })
  m.plan.mockResolvedValue({ slug: 'grow' })
  m.quote.mockResolvedValue(quote)
  m.tenants.mockResolvedValue([{ id: tenantId }])
  m.signup.mockResolvedValue(coupon)
  m.running.mockResolvedValue(coupon)
})

describe('POST /api/ecom/compute/quote with a coupon', () => {
  it('without one answers the quote as before', async () => {
    const res = await POST(req({ planSlug: 'grow', spec: { cpu: 2 } }))
    expect(await res.json()).toEqual(quote)
    expect(m.signup).not.toHaveBeenCalled()
    expect(m.running).not.toHaveBeenCalled()
  })

  it('at sign-up prices the owner’s coupons on the server’s total, each add-on once', async () => {
    const res = await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'monthly', addons: ['ad_free', 'ad_free'] } }))
    expect(await res.json()).toEqual({ ...quote, coupon })
    expect(m.signup).toHaveBeenCalledWith({ planSlug: 'grow', interval: 'monthly', ownerId: 'o1', planPaise: 223500, addons: ['ad_free'] })
  })

  it('for a running store of the owner reads its plan line’s coupon; another owner’s store is not found', async () => {
    expect(await (await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'yearly', tenantId } }))).json()).toEqual({ ...quote, coupon })
    expect(m.running).toHaveBeenCalledWith(tenantId, { planSlug: 'grow', interval: 'yearly', monthlyPaise: 223500 })
    m.tenants.mockResolvedValue([])
    expect((await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'monthly', tenantId } }))).status).toBe(404)
    expect(m.running).toHaveBeenCalledTimes(1)
  })

  it('answers no coupon when there is no price or the pick fails', async () => {
    m.signup.mockRejectedValue(new Error('db down'))
    expect((await (await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'monthly' } }))).json()).coupon).toBeNull()
    m.quote.mockResolvedValue({ ...quote, total: null })
    expect((await (await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'monthly' } }))).json()).coupon).toBeNull()
    expect(m.signup).toHaveBeenCalledTimes(1)
  })

  it('400 on a coupon of unknown add-ons', async () => {
    expect((await POST(req({ planSlug: 'grow', spec: { cpu: 2 }, coupon: { interval: 'monthly', addons: ['spaceship'] } }))).status).toBe(400)
  })
})
