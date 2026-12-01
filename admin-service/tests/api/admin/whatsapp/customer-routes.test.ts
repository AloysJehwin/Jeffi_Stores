import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The customer-money routes of the WhatsApp page: dues and statement, personal coupon, rewards. The lib has its own tests.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), agentRef: async () => ({ adminId: 'admin-1', name: 'Asha', lang: 'en' }) }))
vi.mock('@/lib/whatsapp/customer-money', () => ({ getChatDues: vi.fn(), sendStatement: vi.fn(), createAndSendCoupon: vi.fn(), getChatRewards: vi.fn() }))

import * as statement from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/statement/route'
import * as coupon from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/coupon/route'
import * as rewards from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/rewards/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getSessionRow } from '@/lib/support/sessions'
import { InboxError } from '@/lib/support/inbox/errors'
import { createAndSendCoupon, getChatDues, getChatRewards, sendStatement } from '@/lib/whatsapp/customer-money'

const SID = '11111111-1111-4111-8111-111111111111'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }

type Mod = Record<string, any>
// [label, module, export, url, body, scope it needs, the domain scopes it also needs]
const ROUTES: Array<[string, Mod, 'GET' | 'POST', string, unknown, 'whatsapp:read' | 'whatsapp:write', string[]]> = [
  ['statement', statement, 'GET', '/statement', undefined, 'whatsapp:read', ['orders:read', 'financial:read']],
  ['statement', statement, 'POST', '/statement', {}, 'whatsapp:write', ['orders:read', 'financial:read']],
  ['coupon', coupon, 'POST', '/coupon', { discountType: 'percentage', value: 10 }, 'whatsapp:write', ['coupons:write']],
  ['rewards', rewards, 'GET', '/rewards', undefined, 'whatsapp:read', ['customers:read']],
]

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}${path}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@x.in', role: 'admin', scopes })
const ALL = ['whatsapp:read', 'whatsapp:write', 'orders:read', 'financial:read', 'coupons:write', 'customers:read']
const metaChat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', ...over })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
})

describe.each(ROUTES)('%s %s gates', (_l, mod, method, path, body, scope, domain) => {
  const call = () => mod[method](req(method, path, body), PARAMS)
  it('401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })
  it(`403 without ${scope}`, async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(domain) as any)
    expect((await call()).status).toBe(403)
  })
  it.each(domain)('403 without %s', async d => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL.filter(s => s !== d)) as any)
    expect((await call()).status).toBe(403)
  })
  it("404 unless the chat is on the store's own WhatsApp number", async () => {
    vi.mocked(getSessionRow).mockResolvedValue(metaChat({ wa_provider: 'twilio' }) as any)
    expect((await call()).status).toBe(404)
  })
})

describe('/statement', () => {
  it('GET returns the dues view', async () => {
    vi.mocked(getChatDues).mockResolvedValue({ customerId: 'c1', orders: [], totalDue: 0, credit: null, paymentLinks: true })
    const res = await statement.GET(req('GET', '/statement'), PARAMS)
    expect((await res.json()).customerId).toBe('c1')
    expect(getChatDues).toHaveBeenCalledWith(expect.objectContaining({ id: SID }))
  })
  it('POST sends the statement; window closed is 409 window_closed; other failures are a generic 500', async () => {
    vi.mocked(sendStatement).mockResolvedValueOnce({ message: { id: 'm1' }, orders: 2, totalDue: 500 } as any)
    expect((await (await statement.POST(req('POST', '/statement', {}), PARAMS)).json()).orders).toBe(2)
    vi.mocked(sendStatement).mockRejectedValueOnce(new InboxError('closed', 409, 'window_closed'))
    const closed = await statement.POST(req('POST', '/statement', {}), PARAMS)
    expect(closed.status).toBe(409)
    expect((await closed.json()).code).toBe('window_closed')
    vi.mocked(sendStatement).mockRejectedValueOnce(new Error('razorpay exploded'))
    const boom = await statement.POST(req('POST', '/statement', {}), PARAMS)
    expect(boom.status).toBe(500)
    expect(JSON.stringify(await boom.json())).not.toContain('exploded')
    vi.mocked(getChatDues).mockRejectedValueOnce(new Error('db down'))
    expect((await statement.GET(req('GET', '/statement'), PARAMS)).status).toBe(500)
  })
})

describe('/coupon', () => {
  it('creates and sends with the defaults filled in', async () => {
    vi.mocked(createAndSendCoupon).mockResolvedValue({ message: { id: 'm1' }, code: 'OFFER-ABC', validUntil: 'x' } as any)
    const res = await coupon.POST(req('POST', '/coupon', { discountType: 'fixed', value: 200, minOrder: 999 }), PARAMS)
    expect((await res.json()).code).toBe('OFFER-ABC')
    expect(createAndSendCoupon).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), { discountType: 'fixed', value: 200, minOrder: 999, validDays: 30 }, expect.objectContaining({ adminId: 'admin-1' }))
  })
  it('rejects a bad body (400); window closed is 409; a failure is a generic 500', async () => {
    for (const bad of [{}, { discountType: 'bogus', value: 5 }, { discountType: 'percentage', value: 0 }, { discountType: 'percentage', value: 5, validDays: 400 }]) {
      expect((await coupon.POST(req('POST', '/coupon', bad), PARAMS)).status).toBe(400)
    }
    expect(createAndSendCoupon).not.toHaveBeenCalled()
    vi.mocked(createAndSendCoupon).mockRejectedValueOnce(new InboxError('closed', 409, 'window_closed'))
    expect((await coupon.POST(req('POST', '/coupon', { discountType: 'percentage', value: 10 }), PARAMS)).status).toBe(409)
    vi.mocked(createAndSendCoupon).mockRejectedValueOnce(new Error('insert exploded'))
    const boom = await coupon.POST(req('POST', '/coupon', { discountType: 'percentage', value: 10 }), PARAMS)
    expect(boom.status).toBe(500)
    expect(JSON.stringify(await boom.json())).not.toContain('exploded')
  })
})

describe('/rewards', () => {
  it('GET returns loyalty, referral and game links', async () => {
    vi.mocked(getChatRewards).mockResolvedValue({ loyalty: null, referralUrl: 'https://s/r/X', gameUrl: null })
    expect(await (await rewards.GET(req('GET', '/rewards'), PARAMS)).json()).toEqual({ loyalty: null, referralUrl: 'https://s/r/X', gameUrl: null })
  })
  it('a failure is a generic 500', async () => {
    vi.mocked(getChatRewards).mockRejectedValue(new Error('boom'))
    expect((await rewards.GET(req('GET', '/rewards'), PARAMS)).status).toBe(500)
  })
})
