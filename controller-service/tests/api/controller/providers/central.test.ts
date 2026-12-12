import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'admin' } as any, scopes: [] as (string | null)[] }))
vi.mock('@/lib/controller-auth/gate', () => ({
  CONTROLLER_SID: 'controller_sid',
  requireController: vi.fn(async (_req: unknown, scope: string | null) => {
    h.scopes.push(scope)
    return h.session ?? NextResponse.json({ error: 'Sign in' }, { status: 401 })
  }),
}))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: vi.fn(), centralDelhivery: vi.fn(), centralShiprocket: vi.fn() }))
const sr = vi.hoisted(() => ({ verify: vi.fn() }))
vi.mock('@/lib/shipping/providers', () => ({ getProvider: () => ({ verifyCredentials: sr.verify }) }))
const db = vi.hoisted(() => ({ query: vi.fn(), sqls: [] as string[] }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: db.query }) }))
vi.mock('@/lib/payments/rzp-webhook-health', () => ({ lastRazorpayWebhook: vi.fn(async () => '2026-12-01T08:00:00.000Z') }))
vi.mock('@/lib/integrations/test-connection', () => ({ verifyRazorpayKeys: vi.fn() }))
vi.mock('@/lib/shipping/delhivery', () => ({ verifyDelhiveryToken: vi.fn() }))

import * as route from '@controller/app/api/(controller)/controller/providers/central/route'
import { centralDelhivery, centralRazorpay, centralShiprocket } from '@/lib/integrations/central'
import { verifyRazorpayKeys } from '@/lib/integrations/test-connection'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'

const { GET, POST } = route
const req = (method: string, body?: unknown) =>
  new NextRequest('http://controller.localhost/api/controller/providers/central', {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })

const rzp = { key_id: 'rzp_live_ABCDEFGHIJK', key_secret: 'SECRET-VALUE', webhook_secret: 'WH-SECRET' }

beforeEach(() => {
  vi.clearAllMocks()
  h.scopes = []
  h.session = { userId: 'u1', email: 'a@x.test', role: 'admin' }
  db.sqls = []
  db.query.mockImplementation(async (sql: string) => {
    db.sqls.push(sql)
    return { rows: [{ platform: 3, own: 2 }] }
  })
  vi.mocked(centralRazorpay).mockResolvedValue(rzp)
  vi.mocked(centralDelhivery).mockResolvedValue({ token: 'DELHIVERY-TOKEN-123456' })
  vi.mocked(centralShiprocket).mockResolvedValue(null)
})

describe('Central providers API', () => {
  it('has no way to save or clear a key', () => {
    expect(Object.keys(route).filter(k => ['PUT', 'PATCH', 'DELETE'].includes(k))).toEqual([])
  })

  it('applies the read scope on GET and the write scope on the test', async () => {
    await GET(req('GET'))
    await POST(req('POST', {}))
    expect(h.scopes).toEqual(['providers:read', 'providers:write'])
  })

  it('rejects an unauthenticated caller before touching anything', async () => {
    h.session = null
    expect((await GET(req('GET'))).status).toBe(401)
    expect(centralRazorpay).not.toHaveBeenCalled()
  })

  it('GET returns masked status and never a secret', async () => {
    const text = JSON.stringify(await (await GET(req('GET'))).json())
    const data = JSON.parse(text)
    expect(data.razorpay).toMatchObject({ configured: true, mode: 'live', secretSet: true, webhookSecretSet: true })
    expect(data.razorpay.hint).not.toBe(rzp.key_id)
    expect(data.delhivery).toMatchObject({ configured: true })
    for (const secret of [rzp.key_secret, rzp.webhook_secret, 'DELHIVERY-TOKEN-123456']) expect(text).not.toContain(secret)
  })

  it('GET returns store counts and the last webhook, and says when an account is unset', async () => {
    vi.mocked(centralDelhivery).mockResolvedValue(null)
    const data = await (await GET(req('GET'))).json()
    expect(data.razorpay).toMatchObject({ lastWebhookAt: '2026-12-01T08:00:00.000Z', usage: { storesOnRoute: 3, storesOwn: 2 } })
    expect(data.delhivery).toMatchObject({ configured: false, hint: null, usage: { storesOnPlatform: 3, storesOwn: 2 } })
    expect(data.delhivery.lastWebhookAt).toBeUndefined()
    expect(db.sqls.some(q => q.includes('own_razorpay = false AND razorpay_linked_account_id IS NOT NULL') && q.includes("kind = 'store'") && q.includes("status = 'active'"))).toBe(true)
    expect(db.sqls.some(q => q.includes('own_delhivery = false'))).toBe(true)
  })

  it('GET counts zero stores when the control plane query fails', async () => {
    db.query.mockRejectedValue(new Error('down'))
    const data = await (await GET(req('GET'))).json()
    expect(data.razorpay.usage).toEqual({ storesOnRoute: 0, storesOwn: 0 })
  })

  it('POST tests the account in env', async () => {
    vi.mocked(verifyRazorpayKeys).mockResolvedValue({ ok: true, message: 'Keys accepted' } as never)
    expect(await (await POST(req('POST', { provider: 'razorpay' }))).json()).toEqual({ ok: true, message: 'Keys accepted' })
    expect(verifyRazorpayKeys).toHaveBeenCalledWith(rzp.key_id, rzp.key_secret)
    vi.mocked(verifyDelhiveryToken).mockResolvedValue('invalid' as never)
    expect(await (await POST(req('POST', { provider: 'delhivery' }))).json()).toEqual({ ok: false, message: 'Delhivery rejected the token.' })
  })

  it('POST 400s an unknown provider and reports an unset account', async () => {
    expect((await POST(req('POST', { provider: 'stripe' }))).status).toBe(400)
    vi.mocked(centralDelhivery).mockResolvedValue(null)
    expect(await (await POST(req('POST', { provider: 'delhivery' }))).json()).toEqual({ ok: false, message: 'No central Delhivery account is set.' })
    expect(verifyDelhiveryToken).not.toHaveBeenCalled()
  })

  it('reports the Shiprocket API user without its password and tests it by logging in', async () => {
    vi.mocked(centralShiprocket).mockResolvedValue({ email: 'api-user@example.test', password: 'SR-PASSWORD' })
    sr.verify.mockResolvedValue('valid')
    const text = JSON.stringify(await (await GET(req('GET'))).json())
    expect(JSON.parse(text).shiprocket).toMatchObject({ configured: true })
    expect(text).not.toContain('SR-PASSWORD')
    expect(await (await POST(req('POST', { provider: 'shiprocket' }))).json()).toMatchObject({ ok: true })
    expect(sr.verify).toHaveBeenCalledWith({ email: 'api-user@example.test', password: 'SR-PASSWORD' })
  })
})
