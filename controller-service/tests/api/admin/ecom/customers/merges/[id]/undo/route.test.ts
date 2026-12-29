import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn(), isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn(), onControllerHost: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const lib = vi.hoisted(() => ({ undoMerge: vi.fn() }))
vi.mock('@controller/lib/customers/merge', () => lib)

import { POST } from '@controller/app/api/(admin)/admin/ecom/customers/merges/[id]/undo/route'

const ID = '55555555-5555-4555-8555-555555555555'
const post = (id = ID) => POST(new NextRequest(`http://localhost/api/admin/ecom/customers/merges/${id}/undo`, { method: 'POST' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  gate.controllerSessionOf.mockResolvedValue({ userId: 'u-1', email: 'ops@example.test' })
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'admin', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  scopes.isPlatformAdmin.mockReturnValue(true)
  lib.undoMerge.mockResolvedValue({ ok: true })
})

describe('POST /api/admin/ecom/customers/merges/[id]/undo', () => {
  it('undoes a merge as the signed-in member', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(lib.undoMerge).toHaveBeenCalledWith(ID, expect.objectContaining({ actor: { id: 'u-1', email: 'ops@example.test' } }))
    expect(scopes.hasScope).toHaveBeenCalledWith('admin', [], 'ecom_customers:write')
  })

  it('404s an unknown or malformed id and 409s one undone or merged on since', async () => {
    expect((await post('nope')).status).toBe(404)
    lib.undoMerge.mockResolvedValueOnce({ ok: false, error: 'notFound' })
    expect((await post()).status).toBe(404)
    lib.undoMerge.mockResolvedValueOnce({ ok: false, error: 'laterMerge' })
    const res = await post()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, error: 'laterMerge' })
    lib.undoMerge.mockResolvedValueOnce({ ok: false, error: 'payout', store: 'Asha Studio' })
    const moved = await post()
    expect(moved.status).toBe(409)
    expect(await moved.json()).toEqual({ ok: false, error: 'payout', store: 'Asha Studio' })
  })

  it('401s, 403s and passes the controller host refusal on', async () => {
    auth.authenticateAdmin.mockResolvedValueOnce(null)
    expect((await post()).status).toBe(401)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await post()).status).toBe(403)
    // A store's own admin holding the scope is still refused.
    scopes.isPlatformAdmin.mockReturnValueOnce(false)
    expect((await post()).status).toBe(403)
    gate.controllerHostRefusal.mockResolvedValueOnce(NextResponse.json({ step_up_required: true }, { status: 403 }))
    expect((await post()).status).toBe(403)
    expect(lib.undoMerge).toHaveBeenCalledTimes(0)
  })
})
