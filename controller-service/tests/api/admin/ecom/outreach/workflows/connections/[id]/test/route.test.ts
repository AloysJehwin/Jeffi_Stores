import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ load: vi.fn(), test: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/connections', () => ({ loadConnection: m.load }))
vi.mock('@controller/lib/outreach/workflows/nodes/http', () => ({ testConnection: m.test }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/connections/[id]/test/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const post = (body: unknown, id?: string) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), ctx(id))
const conn = { id: ID, name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'], settings: { baseUrl: 'https://api.example.com' } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.load.mockResolvedValue(conn)
  m.test.mockResolvedValue({ ok: true, status: 200, ms: 12, bodyExcerpt: '{"ok":true}' })
})

describe('POST /workflows/connections/[id]/test', () => {
  it('gates on :write', async () => {
    await post({})
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({})).status).toBe(403)
    expect(m.test).toHaveBeenCalledTimes(1)
  })

  it('calls the given URL, or the base URL, and returns status, timing and the excerpt', async () => {
    expect(await (await post({ url: 'https://api.example.com/me' })).json()).toEqual({ ok: true, status: 200, ms: 12, bodyExcerpt: '{"ok":true}' })
    expect(m.test).toHaveBeenLastCalledWith(conn, 'https://api.example.com/me')
    await post({})
    expect(m.test).toHaveBeenLastCalledWith(conn, undefined)
  })

  it('needs a URL when the connection has no base URL', async () => {
    m.load.mockResolvedValueOnce({ ...conn, settings: {} })
    const res = await post({})
    expect(res.status).toBe(400)
    expect(m.test).not.toHaveBeenCalled()
  })

  it('answers 404 for an unknown connection and 400 for a bad id or body', async () => {
    m.load.mockResolvedValueOnce(null)
    expect((await post({})).status).toBe(404)
    expect((await post({}, 'nope')).status).toBe(400)
    expect((await post({ url: 5 })).status).toBe(400)
    expect((await post({ other: 1 })).status).toBe(400)
  })

  it('passes a failed test through with its redacted error', async () => {
    m.test.mockResolvedValueOnce({ ok: false, status: 0, ms: 3, bodyExcerpt: '', error: 'private_address: That host is not public' })
    const body = await (await post({ url: 'https://localhost/x' })).json()
    expect(body).toMatchObject({ ok: false, status: 0, error: 'private_address: That host is not public' })
  })
})
