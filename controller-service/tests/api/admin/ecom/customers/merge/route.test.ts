import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn(), isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn(), onControllerHost: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const lib = vi.hoisted(() => ({ mergePreview: vi.fn(), mergeCustomers: vi.fn() }))
vi.mock('@controller/lib/customers/merge', () => lib)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/customers/merge/route'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const url = 'http://localhost/api/admin/ecom/customers/merge'
const get = (q = `?main=${A}&other=${B}`) => GET(new NextRequest(url + q))
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }))
const body = (over: Record<string, unknown> = {}) => ({ main: A, other: B, name: null, confirm: 'Asha.K@Example.test', ...over })

const preview = { main: { id: A, email: 'asha@example.test' }, other: { id: B, email: 'asha.k@example.test' }, blocker: null }

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  gate.controllerSessionOf.mockResolvedValue({ userId: 'u-1', email: 'ops@example.test' })
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'admin', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  scopes.isPlatformAdmin.mockReturnValue(true)
  lib.mergePreview.mockResolvedValue(preview)
  lib.mergeCustomers.mockResolvedValue({ ok: true, mergeId: 'm-1' })
})

describe('GET /api/admin/ecom/customers/merge', () => {
  it('shows what would move to a reader', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(preview)
    expect(lib.mergePreview).toHaveBeenCalledWith(A, B)
    expect(scopes.hasScope).toHaveBeenCalledWith('admin', [], 'ecom_customers:read')
  })

  it('400s a bad pair, 404s an unknown one, 401s and 403s', async () => {
    expect((await get('?main=x&other=y')).status).toBe(400)
    lib.mergePreview.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
    auth.authenticateAdmin.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(401)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
  })
})

describe('POST /api/admin/ecom/customers/merge', () => {
  it('merges once the other mail is typed, whatever its case, as the signed-in member', async () => {
    const res = await post(body({ name: 'Asha K' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, mergeId: 'm-1' })
    expect(scopes.hasScope).toHaveBeenCalledWith('admin', [], 'ecom_customers:write')
    expect(lib.mergeCustomers).toHaveBeenCalledWith(A, B, expect.objectContaining({ name: 'Asha K', actor: { id: 'u-1', email: 'ops@example.test' } }))
  })

  it('refuses a wrong confirmation and a bad body without merging', async () => {
    const res = await post(body({ confirm: 'asha@example.test' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'confirmMismatch' })
    expect((await post({ main: A })).status).toBe(400)
    expect(lib.mergeCustomers).not.toHaveBeenCalled()
  })

  it('maps refusals: unknown 404, wrong name 400, blocked 409', async () => {
    lib.mergePreview.mockResolvedValueOnce(null)
    expect((await post(body())).status).toBe(404)
    lib.mergeCustomers.mockResolvedValueOnce({ ok: false, error: 'nameInvalid' })
    expect((await post(body())).status).toBe(400)
    lib.mergeCustomers.mockResolvedValueOnce({ ok: false, error: 'bank' })
    const res = await post(body())
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, error: 'bank' })
    lib.mergeCustomers.mockResolvedValueOnce({ ok: false, error: 'notFound' })
    expect((await post(body())).status).toBe(404)
    lib.mergeCustomers.mockResolvedValueOnce({ ok: false, error: 'payout', store: 'Asha Studio' })
    const moved = await post(body())
    expect(moved.status).toBe(409)
    expect(await moved.json()).toEqual({ ok: false, error: 'payout', store: 'Asha Studio' })
  })

  it('is for platform staff with the write scope only, and stops at the controller host refusal', async () => {
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await post(body())).status).toBe(403)
    // A store's own admin holding the scope is still refused.
    scopes.isPlatformAdmin.mockReturnValueOnce(false)
    expect((await post(body())).status).toBe(403)
    gate.controllerHostRefusal.mockResolvedValueOnce(NextResponse.json({ step_up_required: true }, { status: 403 }))
    expect((await post(body())).status).toBe(403)
    expect(lib.mergeCustomers).not.toHaveBeenCalled()
  })
})
