import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const lib = vi.hoisted(() => ({ deletePreview: vi.fn(), deleteCustomer: vi.fn() }))
vi.mock('@controller/lib/customers/delete', () => lib)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/customers/[id]/delete/route'

const url = 'http://localhost/api/admin/ecom/customers/t-1/delete'
const ctx = { params: Promise.resolve({ id: 't-1' }) }
const get = () => GET(new NextRequest(url), ctx)
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx)

const preview = { id: 't-1', slug: 'acme-site', blocker: null, walletInr: 0, pending: true }

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  gate.controllerSessionOf.mockResolvedValue({ userId: 'u-1', email: 'ops@example.test' })
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'admin', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  lib.deletePreview.mockResolvedValue(preview)
  lib.deleteCustomer.mockResolvedValue({ ok: true, steps: ['close'], removed: {}, recordRemoved: false })
})

describe('GET /api/admin/ecom/customers/[id]/delete', () => {
  it('shows the preview to a reader', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(preview)
    expect(scopes.hasScope).toHaveBeenCalledWith('admin', [], 'ecom_customers:read')
  })

  it('401s, 403s and 404s', async () => {
    auth.authenticateAdmin.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(401)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    lib.deletePreview.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
  })

  it('answers with the host refusal off the controller host', async () => {
    gate.controllerHostRefusal.mockResolvedValueOnce(NextResponse.json({ error: 'not here' }, { status: 404 }))
    expect((await get()).status).toBe(404)
    expect(auth.authenticateAdmin).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/ecom/customers/[id]/delete', () => {
  it('needs the write scope', async () => {
    scopes.hasScope.mockImplementation((_r: string, _s: string[], scope: string) => scope !== 'ecom_customers:write')
    expect((await post({ confirm: 'acme-site' })).status).toBe(403)
    expect(lib.deleteCustomer).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ confirm: '' }], [{ confirm: 'acme-site', walletAckInr: -1 }], ['not json']])('needs a typed name %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(lib.deleteCustomer).not.toHaveBeenCalled()
  })

  it('refuses a name that is not the slug', async () => {
    const res = await post({ confirm: 'acme' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'nameMismatch' })
    expect(lib.deleteCustomer).not.toHaveBeenCalled()
  })

  it('deletes as the signed-in member, passing the wallet amount ticked', async () => {
    const res = await post({ confirm: ' acme-site ', walletAckInr: 120.5 })
    expect(res.status).toBe(200)
    expect(lib.deleteCustomer).toHaveBeenCalledWith('t-1', expect.objectContaining({ actor: { id: 'u-1', email: 'ops@example.test' }, walletAckInr: 120.5 }))
  })

  it('falls back to the admin token when no controller session is found', async () => {
    gate.controllerSessionOf.mockResolvedValueOnce(null)
    await post({ confirm: 'acme-site' })
    expect(lib.deleteCustomer).toHaveBeenCalledWith('t-1', expect.objectContaining({ actor: { id: null, email: 'admin@example.test' }, walletAckInr: null }))
  })

  it.each([
    [{ ok: false, error: 'walletNotAcknowledged' }, 409],
    [{ ok: false, error: 'blocked', blocker: 'store' }, 409],
    [{ ok: false, error: 'stepFailed', step: 'sites', message: 'x', steps: ['close'] }, 500],
    [{ ok: false, error: 'notFound' }, 404],
  ])('maps %j to its status', async (result, status) => {
    lib.deleteCustomer.mockResolvedValueOnce(result)
    expect((await post({ confirm: 'acme-site' })).status).toBe(status)
  })
})
