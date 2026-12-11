import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ get: vi.fn(), del: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ getExecution: m.get, deleteExecution: m.del }))

import { DELETE, GET } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = () => new NextRequest('http://localhost/x')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ execution: { id: ID }, runs: [] })
  m.del.mockResolvedValue({ runs: 2, occurrences: 1 })
})

describe('GET /executions/[id]', () => {
  it('returns the execution with its runs, under :read', async () => {
    const r = await GET(req(), ctx())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ execution: { id: ID }, runs: [] })
    expect(m.get).toHaveBeenCalledWith(ID)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('401/403, 400 on a malformed id, 404 when missing, 500 on failure', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req(), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(req(), ctx())).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    expect((await GET(req(), ctx('nope'))).status).toBe(400)
    m.get.mockResolvedValueOnce(null)
    expect((await GET(req(), ctx())).status).toBe(404)
    m.get.mockRejectedValueOnce(new Error('boom'))
    expect((await GET(req(), ctx())).status).toBe(500)
  })
})

describe('DELETE /executions/[id]', () => {
  it('deletes it with its runs, under :write', async () => {
    const r = await DELETE(req(), ctx())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, runs: 2, occurrences: 1 })
    expect(m.del).toHaveBeenCalledWith(ID, expect.objectContaining({ label: expect.any(String) }))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('401, 400 on a malformed id, 404 when missing, 500 on failure', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await DELETE(req(), ctx())).status).toBe(401)
    expect((await DELETE(req(), ctx('nope'))).status).toBe(400)
    m.del.mockResolvedValueOnce(null)
    expect((await DELETE(req(), ctx())).status).toBe(404)
    m.del.mockRejectedValueOnce(new Error('boom'))
    expect((await DELETE(req(), ctx())).status).toBe(500)
    expect(m.del).toHaveBeenCalledTimes(2)
  })
})
