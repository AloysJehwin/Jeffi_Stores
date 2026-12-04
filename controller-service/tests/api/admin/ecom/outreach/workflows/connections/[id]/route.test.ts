import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), del: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/connections', () => ({ getConnectionView: m.get, updateConnection: m.update, deleteConnection: m.del }))

import { GET, PUT, DELETE } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/connections/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = 'http://localhost/x'
const put = (body: unknown, id?: string) => PUT(new NextRequest(url, { method: 'PUT', body: JSON.stringify(body) }), ctx(id))
const view = { id: ID, name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'], secrets: [{ name: 'ACME_TOKEN', slot: 'token', set: false }], settings: {} }
const usedBy = [{ id: 'w1', name: 'Flow', status: 'active', draft: true, published: true }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ ...view, usedBy })
  m.update.mockResolvedValue({ ...view, name: 'Acme 2' })
  m.del.mockResolvedValue(undefined)
})

describe('GET/PUT/DELETE /workflows/connections/[id]', () => {
  it('gates GET on :read and PUT, DELETE on :write', async () => {
    await GET(new NextRequest(url), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await put({ name: 'x' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    await DELETE(new NextRequest(url, { method: 'DELETE' }), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await DELETE(new NextRequest(url, { method: 'DELETE' }), ctx())).status).toBe(403)
    expect(m.del).toHaveBeenCalledTimes(1)
  })

  it('GET returns the connection and the workflows that use it', async () => {
    expect(await (await GET(new NextRequest(url), ctx())).json()).toEqual({ connection: view, usedBy })
  })

  it('GET is 404 for an unknown connection and 400 for a bad id', async () => {
    m.get.mockResolvedValueOnce(null)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(404)
    expect((await GET(new NextRequest(url), ctx('nope'))).status).toBe(400)
    expect(m.get).toHaveBeenCalledTimes(1)
  })

  it('PUT updates, and refuses an empty body or a bad id', async () => {
    const res = await put({ name: 'Acme 2' })
    expect(res.status).toBe(200)
    expect((await res.json()).connection.name).toBe('Acme 2')
    expect(m.update).toHaveBeenCalledWith(ID, { name: 'Acme 2' })
    expect((await put({})).status).toBe(400)
    expect((await put({ name: 'x' }, 'nope')).status).toBe(400)
  })

  it('PUT maps a validation error to its status', async () => {
    m.update.mockRejectedValueOnce(Object.assign(new Error('Kind must be one of x'), { status: 400 }))
    expect((await put({ kind: 'zzz' })).status).toBe(400)
  })

  it('DELETE answers ok, and 409 while a published active workflow uses it', async () => {
    expect(await (await DELETE(new NextRequest(url, { method: 'DELETE' }), ctx())).json()).toEqual({ ok: true })
    m.del.mockRejectedValueOnce(Object.assign(new Error('Used by active workflows: Flow'), { status: 409 }))
    const res = await DELETE(new NextRequest(url, { method: 'DELETE' }), ctx())
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('Used by active workflows')
    expect((await DELETE(new NextRequest(url, { method: 'DELETE' }), ctx('nope'))).status).toBe(400)
  })
})
