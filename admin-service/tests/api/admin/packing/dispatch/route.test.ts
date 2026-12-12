import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/dispatch', () => ({ dispatchBoard: vi.fn() }))
import { GET } from '@admin/app/api/(admin)/admin/packing/dispatch/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { dispatchBoard } from '@/lib/packing/dispatch'
const auth = vi.mocked(requireAdminScope)
const admin = { adminId: 'a1', role: 'admin', scopes: [], first_name: 'Pat', last_name: 'Packer' } as any
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const req = (method: string, body?: unknown, url = 'http://localhost/api/admin/packing/x') =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (p: { id: string } = { id: 's1' }) => ({ params: Promise.resolve(p) })

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue(admin)
})

describe('GET /api/admin/packing/dispatch', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('GET'))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('GET'))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('returns the dispatch rows for the warehouse', async () => {
    vi.mocked(dispatchBoard).mockResolvedValue([{ sessionId: 's1' }] as any)
    const res = await GET(req('GET', undefined, 'http://localhost/api/admin/packing/dispatch?warehouseId=w1'))
    expect(dispatchBoard).toHaveBeenCalledWith('w1')
    expect((await res.json()).rows).toHaveLength(1)
  })

  it('maps a failure to 500', async () => {
    vi.mocked(dispatchBoard).mockRejectedValue(new Error('db'))
    expect((await GET(req('GET'))).status).toBe(500)
  })
})
