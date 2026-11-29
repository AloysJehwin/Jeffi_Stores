import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  orderMarketplaceGet: vi.fn(),
  orderMarketplaceDocumentGet: vi.fn(),
  orderMarketplaceActionPost: vi.fn(),
  pickupSlotsGet: vi.fn(),
  crossConsoleGet: vi.fn(),
  crossManifestPost: vi.fn(),
  ordersActionPost: vi.fn(),
  queueDocumentGet: vi.fn(),
  testOrderPost: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/marketplace/orders-route', () => ({
  orderMarketplaceGet: m.orderMarketplaceGet,
  orderMarketplaceDocumentGet: m.orderMarketplaceDocumentGet,
  orderMarketplaceActionPost: m.orderMarketplaceActionPost,
  pickupSlotsGet: m.pickupSlotsGet,
  crossConsoleGet: m.crossConsoleGet,
  crossManifestPost: m.crossManifestPost,
  ordersActionPost: m.ordersActionPost,
  queueDocumentGet: m.queueDocumentGet,
  testOrderPost: m.testOrderPost,
}))

import * as detail from '@admin/app/api/(admin)/admin/orders/[id]/marketplace/route'
import * as detailDocument from '@admin/app/api/(admin)/admin/orders/[id]/marketplace/document/route'
import * as detailAction from '@admin/app/api/(admin)/admin/orders/[id]/marketplace/action/route'
import * as pickupSlots from '@admin/app/api/(admin)/admin/orders/[id]/marketplace/pickup-slots/route'
import * as queueConsole from '@admin/app/api/(admin)/admin/orders/marketplace/console/route'
import * as manifest from '@admin/app/api/(admin)/admin/orders/marketplace/manifest/route'
import * as queueAction from '@admin/app/api/(admin)/admin/orders/marketplace/orders/action/route'
import * as queueDocument from '@admin/app/api/(admin)/admin/orders/marketplace/orders/[mid]/document/route'
import * as testOrder from '@admin/app/api/(admin)/admin/orders/marketplace/test-order/route'

const ID = '0b5f1a3e-6a4c-4b7e-9d1a-2f0c8e7b6a51'
const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['orders:read', 'orders:write'] }
const deny = (status: number) => NextResponse.json({ error: 'nope' }, { status })

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>
type Case = {
  name: string
  method: 'GET' | 'POST'
  handler: Handler
  scope: 'orders:read' | 'orders:write'
  impl: keyof typeof m
  params?: Record<string, string>
  args: (req: NextRequest) => unknown[]
}

const CASES: Case[] = [
  { name: 'order detail', method: 'GET', handler: detail.GET as unknown as Handler, scope: 'orders:read', impl: 'orderMarketplaceGet', params: { id: ID }, args: () => [ID] },
  { name: 'order document', method: 'GET', handler: detailDocument.GET as unknown as Handler, scope: 'orders:read', impl: 'orderMarketplaceDocumentGet', params: { id: ID }, args: req => [req, ID] },
  { name: 'order action', method: 'POST', handler: detailAction.POST as unknown as Handler, scope: 'orders:write', impl: 'orderMarketplaceActionPost', params: { id: ID }, args: req => [req, ID, ADMIN] },
  { name: 'pickup slots', method: 'GET', handler: pickupSlots.GET as unknown as Handler, scope: 'orders:read', impl: 'pickupSlotsGet', params: { id: ID }, args: req => [req, ID] },
  { name: 'queue console', method: 'GET', handler: queueConsole.GET as unknown as Handler, scope: 'orders:read', impl: 'crossConsoleGet', args: req => [req] },
  { name: 'manifest', method: 'POST', handler: manifest.POST as unknown as Handler, scope: 'orders:write', impl: 'crossManifestPost', args: req => [req, ADMIN] },
  { name: 'queue action', method: 'POST', handler: queueAction.POST as unknown as Handler, scope: 'orders:write', impl: 'ordersActionPost', args: req => [req, null, ADMIN] },
  { name: 'queue document', method: 'GET', handler: queueDocument.GET as unknown as Handler, scope: 'orders:read', impl: 'queueDocumentGet', params: { mid: ID }, args: req => [req, ID] },
  { name: 'test order', method: 'POST', handler: testOrder.POST as unknown as Handler, scope: 'orders:write', impl: 'testOrderPost', args: req => [req, ADMIN] },
]

const mk = (method: string) =>
  new NextRequest('https://acme.jeffistores.in/api/admin/orders/marketplace', {
    method,
    ...(method === 'GET' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  for (const c of CASES) (m[c.impl] as ReturnType<typeof vi.fn>).mockResolvedValue(NextResponse.json({ ok: true }))
})

describe.each(CASES)('orders marketplace $name route', c => {
  const run = (req = mk(c.method)) => c.handler(req, { params: Promise.resolve(c.params ?? {}) })
  const impl = () => m[c.impl] as ReturnType<typeof vi.fn>

  it(`needs ${c.scope} and calls nothing without it`, async () => {
    m.requireAdminScope.mockResolvedValue(deny(403))
    expect((await run()).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), c.scope)
    m.requireAdminScope.mockResolvedValue(deny(401))
    expect((await run()).status).toBe(401)
    expect(impl()).not.toHaveBeenCalled()
  })

  it('refuses a plan without Orders and calls nothing', async () => {
    m.planGate.mockResolvedValue({ allowed: false, plan: 'starter', upgradeRequired: 'growth' })
    const res = await run()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Orders needs the Growth plan.', upgradeRequired: 'growth' })
    expect(m.planGate).toHaveBeenCalledWith(c.scope)
    expect(impl()).not.toHaveBeenCalled()
  })

  it('hands the request to its handler and returns the answer unchanged', async () => {
    impl().mockResolvedValue(NextResponse.json({ error: 'Pick the units.' }, { status: 400 }))
    const req = mk(c.method)
    const res = await run(req)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Pick the units.' })
    expect(impl()).toHaveBeenCalledTimes(1)
    expect(impl().mock.calls[0]).toEqual(c.args(req))
    expect(impl().mock.calls[0][0]).toBe(c.args(req)[0])
  })
})
