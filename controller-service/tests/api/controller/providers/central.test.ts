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
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/integrations/central', () => ({
  centralAccount: vi.fn(),
  saveCentralAccount: vi.fn(async () => undefined),
  clearCentralAccount: vi.fn(async () => undefined),
}))
const db = vi.hoisted(() => ({ query: vi.fn(), sqls: [] as string[] }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: db.query }) }))
vi.mock('@/lib/tenant-registry/integrations', () => ({
  getIntegrationCredential: vi.fn(async () => ({ meta: { updated_at: '2026-11-30T10:00:00.000Z', updated_by: 'ops@x.test' }, updated_at: '2026-11-01T00:00:00.000Z' })),
}))
vi.mock('@/lib/payments/rzp-webhook-health', () => ({ lastRazorpayWebhook: vi.fn(async () => '2026-12-01T08:00:00.000Z') }))
vi.mock('@/lib/integrations/test-connection', () => ({ verifyRazorpayKeys: vi.fn() }))
vi.mock('@/lib/shipping/delhivery', () => ({ verifyDelhiveryToken: vi.fn() }))

import { GET, PUT, DELETE } from '@controller/app/api/(controller)/controller/providers/central/route'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { centralAccount, clearCentralAccount, saveCentralAccount } from '@/lib/integrations/central'
import { verifyRazorpayKeys } from '@/lib/integrations/test-connection'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'

const req = (method: string, body?: unknown, qs = '') =>
  new NextRequest(`http://controller.localhost/api/controller/providers/central${qs}`, {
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
  vi.mocked(centralAccount).mockImplementation((async (p: string) =>
    p === 'razorpay' ? { value: rzp, source: 'saved' } : { value: { token: 'DELHIVERY-TOKEN-123456' }, source: 'env' }) as never)
})

describe('Central providers API', () => {
  it('applies the read scope on GET and the write scope on PUT and DELETE', async () => {
    await GET(req('GET'))
    await PUT(req('PUT', {}))
    await DELETE(req('DELETE', undefined, '?provider=razorpay'))
    expect(h.scopes).toEqual(['providers:read', 'providers:write', 'providers:write'])
  })

  it('rejects an unauthenticated caller before touching anything', async () => {
    h.session = null
    expect((await GET(req('GET'))).status).toBe(401)
    expect(centralAccount).not.toHaveBeenCalled()
  })

  it('GET returns masked status and never a secret', async () => {
    const res = await GET(req('GET'))
    const text = JSON.stringify(await res.json())
    const data = JSON.parse(text)
    expect(data.razorpay).toMatchObject({ source: 'saved', mode: 'live', secretSet: true, webhookSecretSet: true })
    expect(data.razorpay.hint).not.toBe(rzp.key_id)
    expect(data.delhivery).toMatchObject({ source: 'env' })
    for (const secret of [rzp.key_secret, rzp.webhook_secret, 'DELHIVERY-TOKEN-123456']) expect(text).not.toContain(secret)
  })

  it('GET returns who saved the account, store counts and the last webhook', async () => {
    const data = await (await GET(req('GET'))).json()
    expect(data.razorpay).toMatchObject({ savedAt: '2026-11-30T10:00:00.000Z', savedBy: 'ops@x.test', lastWebhookAt: '2026-12-01T08:00:00.000Z', usage: { storesOnRoute: 3, storesOwn: 2 } })
    expect(data.delhivery).toMatchObject({ source: 'env', savedAt: null, savedBy: null, usage: { storesOnPlatform: 3, storesOwn: 2 } })
    expect(data.delhivery.lastWebhookAt).toBeUndefined()
    expect(db.sqls.some(q => q.includes('own_razorpay = false AND razorpay_linked_account_id IS NOT NULL') && q.includes("kind = 'store'") && q.includes("status = 'active'"))).toBe(true)
    expect(db.sqls.some(q => q.includes('own_delhivery = false'))).toBe(true)
  })

  it('GET counts zero stores when the control plane query fails', async () => {
    db.query.mockRejectedValue(new Error('down'))
    const data = await (await GET(req('GET'))).json()
    expect(data.razorpay.usage).toEqual({ storesOnRoute: 0, storesOwn: 0 })
  })

  it('PUT rejects a missing provider, key id or token with 400', async () => {
    expect((await PUT(req('PUT', { provider: 'stripe' }))).status).toBe(400)
    expect((await PUT(req('PUT', { provider: 'razorpay', key_id: 'rzp_test_x' }))).status).toBe(400)
    expect((await PUT(req('PUT', { provider: 'delhivery', token: '  ' }))).status).toBe(400)
    expect(saveCentralAccount).not.toHaveBeenCalled()
  })

  it('PUT rejects credentials the provider refuses and saves nothing', async () => {
    vi.mocked(verifyRazorpayKeys).mockResolvedValue({ ok: false, message: 'Razorpay said no' } as never)
    const res = await PUT(req('PUT', { provider: 'razorpay', key_id: 'rzp_test_x', key_secret: 'bad' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Razorpay said no' })
    vi.mocked(verifyDelhiveryToken).mockResolvedValue('invalid' as never)
    expect((await PUT(req('PUT', { provider: 'delhivery', token: 'bad' }))).status).toBe(400)
    expect(saveCentralAccount).not.toHaveBeenCalled()
    expect(controllerAudit).not.toHaveBeenCalled()
  })

  it('PUT saves valid Razorpay keys, keeps the saved webhook secret when blank, and audits without secrets', async () => {
    vi.mocked(verifyRazorpayKeys).mockResolvedValue({ ok: true, message: 'Keys accepted' } as never)
    const res = await PUT(req('PUT', { provider: 'razorpay', key_id: 'rzp_live_NEWKEY123456', key_secret: 'NEW-SECRET', webhook_secret: '' }))
    expect(res.status).toBe(200)
    expect(vi.mocked(saveCentralAccount).mock.calls[0][0]).toBe('razorpay')
    expect(vi.mocked(saveCentralAccount).mock.calls[0][1]).toEqual({ key_id: 'rzp_live_NEWKEY123456', key_secret: 'NEW-SECRET', webhook_secret: 'WH-SECRET' })
    const audit = vi.mocked(controllerAudit).mock.calls[0][0]
    expect(audit).toMatchObject({ action: 'central_provider_saved', entityType: 'central_provider', entityId: 'razorpay', actorId: 'u1' })
    expect(JSON.stringify(audit)).not.toContain('NEW-SECRET')
    expect(JSON.stringify(await res.json())).not.toContain('NEW-SECRET')
  })

  it('PUT saves a valid Delhivery token even when Delhivery cannot be reached', async () => {
    vi.mocked(verifyDelhiveryToken).mockResolvedValue('unreachable' as never)
    const res = await PUT(req('PUT', { provider: 'delhivery', token: ' tok-123456789 ' }))
    expect(res.status).toBe(200)
    expect(vi.mocked(saveCentralAccount).mock.calls[0][1]).toEqual({ token: 'tok-123456789' })
    expect(vi.mocked(controllerAudit).mock.calls[0][0]).toMatchObject({ action: 'central_provider_saved', entityId: 'delhivery' })
  })

  it('DELETE clears the saved account and audits; an unknown provider is 400', async () => {
    const res = await DELETE(req('DELETE', undefined, '?provider=delhivery'))
    expect(res.status).toBe(200)
    expect(clearCentralAccount).toHaveBeenCalledWith('delhivery')
    expect(vi.mocked(controllerAudit).mock.calls[0][0]).toMatchObject({ action: 'central_provider_cleared', entityId: 'delhivery' })
    expect((await DELETE(req('DELETE', undefined, '?provider=nope'))).status).toBe(400)
  })
})
